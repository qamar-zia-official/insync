# Current architecture and request lifecycle

Status: reflects the implemented V1 inventory/Shopify slice as of 2026-12-05. The root
[`ARCHITECTURE.md`](../ARCHITECTURE.md) remains the long-range plan; this document describes the
code that exists now and how a request moves through it.

## 1. Repository map

```
apps/
  api/      Hono HTTP API, auth middleware, composition root, Shopify OAuth/webhook entry points
  web/      Next.js dashboard (not yet consuming the provider read routes)
packages/
  domain/         Pure entities, ids, transitions, errors, summary math
  contracts/      Versioned Zod wire schemas and inferred types
  application/    Versioned use cases and ports; no HTTP or provider payloads
  db/             Drizzle schema, migrations, versioned repository adapters
  integrations/   Provider connectors (currently Shopify v1) behind application ports
  ui/             Shared UI primitives
  typescript-config/ eslint-config/  Tooling only
```

Allowed dependency direction:

```
apps/api ──► contracts
    │           ▲
    ├────────► application ──► domain
    │               ▲
    ├────────► db ──┘
    └────────► integrations ──► application (port types) + domain
```

- `domain` depends on nothing in the workspace.
- `application` depends on `domain`; it must not import `contracts`, `db`, or `integrations`.
- `db` and `integrations` implement application ports; they may depend on `application` types.
- Only composition roots (`apps/api/src/composition.ts`) know concrete repositories and
  connectors exist.
- `integrations` never imports `db`; credentials arrive through injected resolvers.

## 2. Versioning

- HTTP: `apps/api/src/v1/`, mounted under `/v1`.
- Wire schemas: `packages/contracts/src/v1/`.
- Use cases and ports: `packages/application/src/v1/`.
- Repositories: `packages/db/src/repositories/v1/`.
- Connectors: `packages/integrations/src/shopify/v1/`.

A behavior or payload change that existing consumers must not see gets a `v2` sibling. Database
migrations are independent of API versions and are additive/backward-compatible first.

## 3. Runtime composition

`apps/api/src/app.ts` builds a Hono app, installs request-id/CORS/error middleware, mounts the
public Shopify routes and the versioned `/v1` router.

`apps/api/src/composition.ts` is the only wiring point:

1. Create the Neon/Drizzle database handle.
2. Create repositories (organizations, channels, pending installs, sync runs, inventory,
   webhook claims).
3. Create the Shopify credentials resolver; it reads channel credentials from the channel
   repository and returns `{ shop, accessToken }`.
4. Create the Shopify inventory source with that resolver.
5. Build the `InventorySourceRegistry`.
6. Build every use case with its repositories, ports, clock and logger.
7. Return the container stored on the Hono context.

## 4. Request lifecycle

### 4.1 Operator read: live Shopify products

`GET /v1/organizations/:organizationId/channels/:channelId/shopify/products?limit=25&cursor=…`

1. `apps/api/src/v1/router.ts` applies `requireOperator` (bearer `OPERATOR_API_TOKEN`).
2. The route calls `channelScopeFromParams`:
   - validates both UUIDs with `ChannelParamsSchema`;
   - loads the channel through `getChannel` so a channel from another organization is a
     `not_found`, not an implicit cross-tenant read;
   - returns the provider-neutral `ChannelScope`.
3. The route rejects a non-Shopify channel with `unsupported`.
4. It validates `limit`/`cursor` with `CursorPageQuerySchema`, caps the page size, and calls
   `sources.get("shopify").fetchProductsPage({ scope, limit, cursor })`.
5. The Shopify connector resolves credentials, runs a cost-bounded GraphQL query, validates the
   response with Zod, follows nested variant cursors, and translates Shopify GIDs/payloads into
   `ProviderProduct[]`.
6. The route serializes `{ data, page: { limit, nextCursor } }`.

The local projection routes use the same scope/auth path but read from the database:
`/products`, `/locations`, `/levels`, `/inventory/summary`, `/sync-runs`, `POST /sync`.

### 4.2 Shopify install and callback

1. `GET /shopify/install?shop=…&org=…` (public) validates the shop and organization, revokes any
   older `pending` row for the same organization/provider/shop, inserts a new `pending_installs`
   row with a random state and expiry, and redirects to Shopify.
2. `GET /shopify/callback` (public) verifies Shopify's query HMAC over the raw query string.
3. It atomically claims the matching `state` + `provider` + `shop` row while it is `pending` and
   unexpired, moving it to `processing`.
4. It exchanges the authorization code for an offline token and calls `connectChannel` using the
   organization stored on the claimed row, never the callback query.
5. It marks the row `consumed` and links the channel, or records `failed` with a short reason.
   Codes, HMACs and tokens are never stored in `pending_installs`.

### 4.3 Shopify webhook

`POST /v1/webhooks/shopify` (public, HMAC-verified):

1. Read the raw body before parsing.
2. Verify `X-Shopify-Hmac-SHA256` with the app webhook secret, timing-safe.
3. Resolve the channel from `(provider, externalId)`.
4. Claim `(channel_id, delivery_id)` atomically in `webhook_events`.
5. Translate the topic to a neutral event and apply the inventory delta.
6. Mark the claim `processed` or `failed`; duplicates are acknowledged without work.

### 4.4 Full inventory sync

`POST /v1/organizations/:organizationId/channels/:channelId/sync`

1. Auth/scope resolution as in §4.1.
2. Insert a `running` sync run.
3. `fetchSnapshot` reads products/variants, locations and levels from Shopify.
4. Upsert every row with `last_seen_sync_run_id = run.id`, then delete rows whose marker is
   different. This prune-by-marker strategy replaces a transaction because Neon HTTP has no
   interactive transactions.
5. Mark the run `succeeded` with counts, or `failed` and rethrow.

### 4.5 Manual level adjustment

`PATCH /v1/organizations/:organizationId/channels/:channelId/levels/:levelId`

1. Auth/scope/body validation (`available`, `reason`, optional `note`, `applyToProvider`).
2. If `applyToProvider` is true, the provider write happens first.
3. Only after a successful provider write does the local level update and append an adjustment
   row.

## 5. Error handling

- Expected business outcomes are `kind`-tagged unions returned by use cases.
- Faults throw `AppError` with a stable code and safe message.
- `apps/api/src/lib/errors.ts` maps codes to HTTP statuses and returns
  `{ error: { code, message, requestId } }`.
- Provider transport/GraphQL/Zod failures are translated at the integration boundary into
  `AppError` with context such as `operation`, `reason`, `issues`, or `graphQlErrors`. Secrets
  and tokens are never included.
- Logs use the injected `Logger`; request failures include the request id and safe metadata.

## 6. Shopify connector safeguards

- API version is pinned in `packages/integrations/src/shopify/v1/config.ts`.
- GraphQL responses are untrusted and validated with Zod.
- Missing/null connections become empty arrays; malformed nodes fail with field paths.
- Outer page size is capped and inner page size is derived so the nested query cost stays within
  Shopify's limit. Nested variants/levels follow their own cursors.
- Page loops detect repeated cursors and cap total pages.

## 7. Database and tenancy

- `organizations` own `channels`; channels are globally unique on `(provider, external_id)`.
- `channel_credentials` is one row per channel and is never returned by the API.
- Inventory projections are keyed by channel + external id and carry a sync-run prune marker.
- `webhook_events` has a unique `(channel_id, delivery_id)` claim.
- Every repository method that touches business data takes a scope; no bare-id reads.
- Migrations live in `packages/db/drizzle/`; current generated migrations are
  `20261130071931_solid_kronos` and `20261130125550_brainy_alice` (pending installs).

## 8. Adding a feature

1. Add/extend domain types and invariants.
2. Add a versioned Zod schema in `contracts/v1` and infer its type.
3. Add a port in `application/v1/ports` if an external capability is needed.
4. Add a `createX(deps)` use case returning `x(input)`; expected outcomes are unions, faults
   throw `AppError`.
5. Implement the adapter in `db` or `integrations` and register it in `apps/api/src/composition.ts`.
6. Add the route in `apps/api/src/v1/routes`, mount it under `/organizations`, and use the shared
   auth/scope/page helpers.
7. Add focused tests: domain rules, contract parsing, use case behavior, connector translation,
   and route auth/scope/envelope.
8. Update `docs/INVENTORY.md`, `ARCHITECTURE.md`, and `changes.md`.

## 9. Known limitations

- `/shopify/install` is public; the pending row records intent but does not authenticate the
  dashboard caller.
- `processing` pending installs left by a crash are not swept automatically.
- The full snapshot route is unpaginated and intended for bounded catalogs.
- No database integration test suite and no live Shopify end-to-end test exist.
- Orders, allocation, fulfillment groups, shipment planning, tracking and returns are not
  implemented yet.
