# Current architecture and fulfillment lifecycle

Status: verified against the working tree on 2026-12-25 (includes the uncommitted 2026-12-22/23
provider fixes, dark shadcn console, and Shopify webhook registration at OAuth callback). The
root [`ARCHITECTURE.md`](../ARCHITECTURE.md) is the long-range plan; this file describes the
code that exists now and how requests move through it. For the teaching walkthrough, design
reasoning, failure modes, and growth paths, see
[`docs/LEARNING-GUIDE.md`](./LEARNING-GUIDE.md).

## 1. Repository map

```
apps/
  api/      Hono HTTP API, composition root, operator routes, OAuth and webhook entry points
  web/      Next.js 16 operator console (consumes the HTTP API, never the database)
packages/
  domain/           Pure entities, order state machine, errors, channel records
  contracts/        Versioned Zod wire schemas and inferred types
  application/      Versioned use cases and ports; no HTTP or provider payloads
  db/               Drizzle schema, migrations, versioned repository adapters
  integrations/     Per-provider adapters (each <provider>/v1):
                    shopify, wms (mock + webhook verifier), shippo, mapbox, resend
  ui/               Shared shadcn/ui primitives and theme tokens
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

apps/web ──► contracts (response/request schemas) + domain (constants/descriptions)
             and calls the API over HTTP only
```

- `domain` depends on nothing in the workspace.
- `application` depends on `domain`; it must not import `contracts`, `db`, or `integrations`.
- `db` and `integrations` implement application ports; they may depend on `application` types
  and `domain`. `integrations` never imports `db`; credentials/state arrive through injected
  resolvers/config.
- Only composition roots (`apps/api/src/composition.ts`) know concrete repositories and
  connectors exist.
- The TikTok Shop connector was removed on 2026-12-16; `ProviderKey` still admits `tiktok` for
  future re-integration, but `ORDER_SOURCES` is `["api", "shopify"]` and
  `orderSourceForProvider` currently returns `"shopify"`.
- These dependency rules are enforced by convention/review today. `no-restricted-imports` is
  described in `CONVENTIONS.md` §13 but is not yet configured in `packages/eslint-config`.

## 2. Versioning

- HTTP: `apps/api/src/v1/`, mounted under `/v1`.
- Wire schemas: `packages/contracts/src/v1/`.
- Use cases and ports: `packages/application/src/v1/`.
- Repositories: `packages/db/src/repositories/v1/`.
- Connectors: `packages/integrations/src/shopify/v1/` (also `webhook-registration.ts`),
  `packages/integrations/src/wms/v1/` (mock WMS + WMS webhook verifier),
  `packages/integrations/src/shippo/v1/` (rates/labels/tracking),
  `packages/integrations/src/mapbox/v1/` (geocoding + driving distance), and
  `packages/integrations/src/resend/v1/` (email + noop sender).
- Dashboard: `apps/web/features/v1/` (orders, exceptions, warehouses, organizations).

A behavior or payload change that existing consumers must not see gets a `v2` sibling. Database
migrations are independent of API versions and are additive/backward-compatible first. Frozen
compatibility fixtures described in the root plan are not present yet.

## 3. Runtime composition

`apps/api/src/http-app.ts` builds a Hono app: request-id middleware (accepts a valid `x-request-id`
or generates a UUID), CORS (allowlist from `WEB_APP_URL`; localhost allowed outside
production), `/health`, public Shopify OAuth routes (`/shopify/install`, `/shopify/callback`),
and the versioned `/v1` router. `apps/api/src/index.ts` default-exports the configured Hono app
for Vercel's Hono preset; `apps/api/src/serve.ts` runs the same app with `Bun.serve()` for local
`dev`/`start`. See [`docs/DEPLOYMENT-VERCEL.md`](./DEPLOYMENT-VERCEL.md) for Vercel project
settings.

`apps/api/src/v1/router.ts` mounts `/webhooks` publicly (Shopify, WMS, Shippo) and guards
organizations, warehouses, orders, and exceptions with `requireOperator`.

`apps/api/src/composition.ts` is the only wiring point:

1. Create the Neon/Drizzle database handle (`@repo/db`).
2. Create repositories (organizations, channels, pending installs, orders, warehouses,
   exceptions, WMS event claims, webhook claims).
3. Create the `createMockWms()` implementation of `WarehouseManagementSystem` (always mock
   today; no real-WMS env or adapter exists).
4. Create optional real adapters when their env is configured: Shippo (`SHIPPO_API_TOKEN`),
   Mapbox distances (`MAPBOX_ACCESS_TOKEN`), and Resend notifications (`RESEND_API_KEY` +
   `NOTIFY_EMAIL`, with `NOTIFY_FROM_EMAIL` defaulting to `onboarding@resend.dev`). Without
   them: no distances (only single-warehouse allocation), no labels (packed orders keep no
   shipment), and notifications become a logging no-op sender.
5. Build the use cases with repositories, ports, clock, logger, and `WMS_WAREHOUSE_ID`.
6. Build the Shopify webhook connector, WMS webhook verifier, and the Shopify OAuth connector
   (the OAuth connector is constructed but not currently called by the routes; routes exchange
   the token and register webhooks directly).
7. Return the `Container` stored on the Hono context.

`WMS_WAREHOUSE_ID` defaults to `mock-warehouse`. `WMS_WEBHOOK_SECRET` is required because the
WMS webhook is a public write boundary. `SHOPIFY_WEBHOOK_BASE_URL` (or `WEB_APP_URL`) is needed
during OAuth callback to register webhook subscriptions.

## 4. Order model

Order statuses and transitions live in `packages/domain/src/order.ts`:

```
received ──► submitted ──► accepted ──► picking ──► packed ──► shipped ──► delivered
    │             │            │           │          │
    └─────────────┴────────────┴───────────┴──────────┴────► cancelled / failed
```

- `ORDER_TRANSITIONS`: `shipped` only moves to `delivered`; terminal states have no outgoing
  transitions. Note: the operator `cancelOrder` use case passes `from: [order.status]` for any
  non-terminal status (including `shipped`) directly to the repository CAS, so the enforced
  behavior is wider than the `shipped` row in `ORDER_TRANSITIONS`. Treat this as a known
  transition-rule inconsistency to resolve when cancellation rules are tightened.
- Sources are `api` and `shopify` (TikTok removed; `ProviderKey` still lists `tiktok`).
- Money is stored as integer minor units (`...Cents`); timestamps are ISO strings on domain
  records and `timestamptz` in the database.
- Orders are idempotent on `(organization_id, source, external_order_id)`.
- Every status change appends an `order_events` row (append-only history).
- `fulfillment_plan` is JSONB: `{ groups: [{ index, warehouseId, items: [{sku, quantity}],
  wmsOrderId }] }`; `shipping_preference` is `cheapest | fastest | balanced | null`.

## 5. Request lifecycle

### 5.1 Operator API

All `/v1` routes except `/v1/webhooks/*` require `Authorization: Bearer $OPERATOR_API_TOKEN`
(timing-safe compare). In development, an unset token authenticates as `dev`; production
refuses to start without it. Validation failures return 422; `requireOperator` failures 401.

`POST /v1/orders` (intake):

1. `IngestOrdersRequestSchema` validates a batch of 1–100 orders; `source` defaults `"api"`,
   `submitToWms` defaults `true`, `warehouseId` and `shippingPreference` are optional top-level
   fields. (Each order schema also accepts a `shippingPreference` field, but the route/use case
   only use the top-level value for all orders.)
2. `ingestOrders` verifies the organization exists (else 404), then per order creates it
   idempotently with `createIfAbsent`; new orders get a `received` event.
3. When `submitToWms` is true it runs `allocateOrder` and then `submitOrder`. For an existing
   order already past `received`, `allocateOrder` returns `invalid_status`, which ingest maps
   to `submission: { kind: "failed", message: "allocation:invalid_status" }` (order unchanged).
   The `submitNow` closure returns `skipped` only if the order is `received` and already has a
   `wmsOrderId`.
4. Response 201: `{ data: { results: [{ kind: "created"|"duplicate", order, submission }] } }`
   where `submission` is `submitted|skipped|failed` with `wmsOrderId` and optional `message`.

Other operator routes:

- `GET /v1/orders?organizationId=…` lists orders, optional `status`, `limit`/`offset` (offset
  paging returns `page.nextOffset` when a full page is returned).
- `GET /v1/orders/:orderId?organizationId=…` returns `{ order, events, shipment }`.
- `POST /v1/orders/:orderId/allocate` body `{ organizationId }` re-runs allocation for a
  `received` order; returns `{ order, groups: number }`; failures map to 409.
- `POST /v1/orders/:orderId/submit` body `{ organizationId, warehouseId? }` retries submission
  for a `received` order.
- `POST /v1/orders/:orderId/cancel` body `{ organizationId, reason? }` cancels at the WMS first
  when a `wmsOrderId` exists, then transitions to `cancelled`; WMS refusal/error opens a
  `cancellation_failed` exception and returns 409/502.
- `GET /v1/exceptions?organizationId=…&status=…` lists organization exceptions.
- `POST /v1/exceptions/:exceptionId/resolve` body `{ organizationId, status:
  "resolved"|"dismissed", note? }` closes an open exception (only open rows update; otherwise
  404).
- `GET /v1/organizations`, `POST /v1/organizations`, `GET /v1/organizations/:organizationId`,
  `GET /v1/organizations/:organizationId/channels`,
  `GET /v1/organizations/:organizationId/channels/:channelId`.
- `POST`/`GET /v1/organizations/:organizationId/warehouses`.

### 5.2 Shopify OAuth install and webhook registration

- `GET /shopify/install?shop=…&org=…` (public) validates the shop domain and organization UUID,
  creates a `pending_installs` row (random 64-hex state, scopes, redirect URI, 10-minute expiry,
  revoking older `pending` rows for the same org/provider/shop), and redirects to Shopify's
  OAuth authorize URL.
- `GET /shopify/callback` verifies Shopify's query HMAC over sorted query params (`%20` for
  spaces), validates shop/state/code, and atomically claims the `pending` unexpired row
  (`state + provider + externalId`) moving it to `processing`. It then exchanges the code at
  `https://<shop>/admin/oauth/access_token`, registers the webhook topics
  (`orders/create`, `orders/updated`, `orders/cancelled`, `orders/delete`, `app/uninstalled`)
  at `${SHOPIFY_WEBHOOK_BASE_URL ?? WEB_APP_URL}/v1/webhooks/shopify` via
  `registerShopifyWebhooks` (a 422 "already been taken" response is treated as success),
  connects the channel (upsert + credentials), and completes the install (`processing →
  consumed`, linking `channelId`). Errors mark the pending install `failed` with a reason.
- Known limitation: `/shopify/install` is public; no dashboard user is authenticated.

### 5.3 Shopify order webhook

`POST /v1/webhooks/shopify` (public, HMAC-verified):

1. Read the raw body; verify `X-Shopify-Hmac-SHA256` with `SHOPIFY_WEBHOOK_SECRET`
   (HMAC-SHA256 base64 over raw bytes, timing-safe). Require topic, shop, and webhook id
   headers; capture `X-Shopify-Event-Id` when present.
2. Translate topics: `orders/create` and `orders/updated` → `order_upserted` (neutral order
   shape via provider schema + translation); `orders/cancelled` / `orders/delete` →
   `order_cancelled`; `app/uninstalled` → `channel_uninstalled`; other topics → `ignored`.
3. `applyOrderWebhook` resolves the channel by `(provider, externalId)` (unknown → 404), claims
   `(channel_id, delivery_id)` in `webhook_events` (duplicates acknowledged `duplicate` without
   work), then dispatches:
   - `order_upserted` → `ingestOrders` with the channel's organization, source from
     `orderSourceForProvider` (currently `"shopify"`), channel id, `submitToWms: true`;
   - `order_cancelled` → look up by `(org, source, externalOrderId)`; unknown → create
     `unknown_order` exception, mark claim processed, ack `processed`; known → `cancelOrder`;
   - `channel_uninstalled` → mark channel uninstalled;
   - `ignored` → no-op.
4. Mark claim `processed` or (on error) `failed` with fault code, logging with traceId.
   Note: order ingest/cancel outcomes after a successful webhook claim are not inspected
   further; a failed WMS submission still leaves the webhook acknowledged as processed.

### 5.4 Allocation and submission

1. `allocateOrder` requires a `received` order:
   - Lists active warehouses for the organization. With none, returns
     `allocation_failed: "no_active_warehouses"` (ingest falls back to
     `warehouseId ?? draft.warehouseId ?? WMS_WAREHOUSE_ID`; the allocate route maps it to 409).
   - Fetches WMS availability per SKU per warehouse (provider error → treated as zero
     availability) and optional Mapbox driving distances (error → null distance).
   - Candidates: every single warehouse whose available units cover all item quantities; plus,
     when distances are configured, one greedy nearest-first split (take from each warehouse in
     ascending distance until quantities are covered). Without distances, no split candidate.
   - Selects fewest groups, then lowest total distance (missing distance sorts last; split
     distance sums group distances treating missing as 0).
   - No candidate → `allocation_failed: "insufficient_stock"` (ingest opens an
     `allocation_failed` exception and leaves the order `received`).
   - Persists the plan via `orders.savePlan`, appends an `allocated` order event (from/to both
     the current `received` status), logs, returns `{ kind: "allocated", order, groups }`.
   - Availability is advisory: stock is not reserved or locked between allocation and
     fulfillment.
2. `submitOrder` requires `received` and no `wmsOrderId`:
   - With a plan: submits each group to the WMS with only that group's items and the group's
     warehouse; collects per-group WMS ids. WMS rejection transitions `received → failed`,
     appends a `failed` event, creates a `wms_rejected` exception. WMS throwing creates a
     `wms_failed` exception and leaves the order `received` for retry.
   - After all groups succeed: CAS `received → submitted` (first group's WMS id becomes the
     order's `wmsOrderId`), saves the plan again with per-group WMS ids, appends `submitted`.
   - Without a plan: submits once with `warehouseId ?? order.warehouseId ?? default`, same
     failure handling.
   - The mock WMS stores orders by order id and derives `wms_<orderId>`, so groups share an id
     in local dev; a real WMS would issue distinct ids.

### 5.5 WMS webhook

`POST /v1/webhooks/wms` (public, HMAC-verified):

1. Verify `X-WMS-Signature` as HMAC-SHA256 hex of the raw body with `WMS_WEBHOOK_SECRET`
   (timing-safe); parse `WmsEventPayloadSchema` (discriminated union on `type`).
2. `applyWmsEvent` finds the order, claims `(organization_id, event_id)` in `wms_events`
   (conflict → `duplicate`, acknowledged `duplicate`).
3. Maps the WMS type to a target status (`accepted`, `picking`, `packed`, `shipped`,
   `delivered`, `cancelled`, `failed`), checks `canTransitionOrder`; if invalid, marks the claim
   failed, creates an `invalid_transition` exception with `eventId/from/to`, returns
   `invalid_transition` (route acks `ignored`, HTTP 200).
4. On valid transition: CAS `orders.transition({ from: [order.status], to: nextStatus, at:
   occurredAt, wmsOrderId? })`; append an order event (`actor: "wms"`); for `shipped` upsert
   shipment `in_transit` with carrier/tracking/shippedAt; for `delivered` upsert shipment
   `delivered`; for `packed` run `selectShipment` with preference `shippingPreference ??
   "balanced"` and log a warning if it does not create/skip a shipment; for shipped/delivered
   send notification if configured; mark claim processed.
5. On error: mark claim failed, log, rethrow.

Notes:

- A claim that crashes while `processing` (or is marked `failed`) still conflicts on retry with
  the same `eventId`, so it is treated as `duplicate`. Retry/reclaim policy is a known gap.
- A successfully accepted webhook is not a successfully completed fulfillment operation; the
  persisted order/shipment state is the source of truth.

### 5.6 Carrier selection and label purchase

On `packed`, `selectShipment`:

1. Skips if the order already has a shipment with a `trackingNumber` (`already_purchased`), or
   if status is not `packed`/`picking`, or no warehouse can be resolved (first plan group's
   warehouse, else `order.warehouseId`).
2. Returns `shipping_unavailable` if no Shippo provider is configured.
3. Quotes Shippo for the whole order from that single warehouse's address to the order's
   shipping address (Shippo parcels are configured with default weight/dimensions in
   `shippo/v1/config.ts`). Quote errors append an order event of type `order.status` (actor
   `"shipping"`, message `Shipping quote failed: <code>`) and return `carrier_failed`.
4. Selects one rate by preference: `cheapest` (price, then days), `fastest` (days, then price),
   `balanced` (price + days × 1000 cents; $10/day).
5. Purchases the label through Shippo; upserts shipment `label_created` with carrier, service,
   tracking number/url; logs; sends notification when configured. Purchase errors append an
   order event (`Label purchase failed: <code>`) and return `carrier_failed`.
6. Failures are returned as outcomes, not thrown, and **no exception row is created today**
   (the `carrier_failed` exception type exists in the domain/UI vocabulary but is unused);
   `applyWmsEvent` logs a warning and the claim is still processed. The order remains `packed`
   with no shipment until manually retried or re-driven by a new `packed` event.

### 5.7 Shippo tracking webhook

`POST /v1/webhooks/shippo` (public, **unsigned** by Shippo):

1. Parse the body with `ShippoWebhookPayloadSchema` (permissive; extracts a tracking number
   from `data.tracking_number` or top-level `tracking_number`). No tracking number → ack
   `ignored` with `deliveryId: "unknown"`.
2. `applyTrackingWebhook` looks up the shipment by tracking number (`findShipmentByTracking`).
3. `applyTrackingUpdate` re-fetches authoritative status from Shippo
   (`shipping.fetchTracking`) — an untrusted body never sets state. `DELIVERED` while the order
   is `shipped` CAS-transitions `shipped → delivered`, appends a `delivered` event
   (`actor: "carrier"`), upserts shipment `delivered`, and notifies if configured; `FAILURE`
   marks shipment `exception`; other statuses map to `in_transit`; status changes are upserted
   preserving existing carrier/tracking fields.
4. Route acks `processed` for `applied`/`unchanged`, otherwise `ignored` (HTTP 200).

## 6. Error handling

- Expected business outcomes are `kind`-tagged unions returned by use cases.
- Faults throw `AppError` with a stable code (11 codes), a client-safe `publicMessage`, and a
  detailed printed `message` including `code=… retryable=…` plus sorted context and cause
  chain for logs/stacks. API responses only ever carry `publicMessage`.
- `apps/api/src/lib/errors.ts` maps codes to HTTP statuses: validation_failed 422,
  unauthenticated 401, forbidden 403, not_found 404, conflict 409, unsupported 501,
  rate_limited 429, dependency_failed 502, dependency_timeout 504, uncertain_outcome 503,
  internal 500. Envelope: `{ error: { code, message, requestId } }`.
- `onError` logs `request.failed` with requestId, code, method, path, retryable, and safe
  context. Not-found responses use the same envelope shape.
- Provider transport, signature, and Zod failures are translated at the integration boundary
  into `AppError` with context (`provider`, `operation`, `reason`, status, truncated provider
  message). Secrets, tokens, and full customer payloads are never logged.
- Known doc drift: `CONVENTIONS.md` lists different HTTP statuses for `unsupported`/
  `validation_failed`; the API mapping above reflects the code.

## 7. Database and tenancy

- `organizations` own `channels`; channels are globally unique on `(provider, external_id)`.
- `channel_credentials` is one row per channel (tokens never leave the db/integration layer).
- `pending_installs` has unique `state`, status lifecycle, expiry, optional channel link.
- `webhook_events` has a unique `(channel_id, delivery_id)` claim.
- `orders` are unique on `(organization_id, source, external_order_id)`; `fulfillment_plan`
  JSONB; `shipping_preference`.
- `order_items`, `order_events`, `shipments` cascade from the order; `shipments` is unique per
  order and has a tracking-number index.
- `order_exceptions` belongs to an organization and optionally an order (cascade org, set-null
  order).
- `wms_events` is unique on `(organization_id, event_id)` and cascades from the order.
- `warehouses` belong to an organization; address is JSONB.
- Every order/exception repository method requires the owning organization id; channels are
  addressed via `ChannelScope`; a bare order id cannot cross a tenant boundary.
- No interactive transactions (Neon HTTP): correctness relies on unique constraints, atomic
  claims (`ON CONFLICT DO NOTHING RETURNING`), CAS updates, and upserts. Known partial-write
  windows exist (order row vs items/events; transition vs event/plan save).
- Migrations live in `packages/db/drizzle/`:
  `20261130071931_solid_kronos` (organizations/channels/inventory, legacy copied),
  `20261130125550_brainy_alice` (pending installs),
  `20261211094506_even_human_robot` (fulfillment tables, drops inventory),
  `20261215052444_mixed_bishop` (warehouses + order columns, additive).

## 8. Dashboard (`apps/web`)

Next.js 16 console with `cacheComponents: true`; route shells prerender and dynamic sections
stream inside `<Suspense>` after `await connection()`. `features/v1/{orders,exceptions,
warehouses,organizations}` each contain:

- `api/*.server.ts` — one `server-only` function per endpoint, calling `lib/api-client.ts`
  (base URL `API_URL ?? NEXT_PUBLIC_API_URL`; server-side bearer `OPERATOR_API_TOKEN`; no-store;
  response parsing via `@repo/contracts` schemas; unknown field tolerated in responses,
  mismatch becomes `ApiError`);
- `actions.ts` — `"use server"` mutation actions that parse `FormData` with contract request
  schemas, call the API client, `revalidatePath`, and return `ActionState`;
- client components using `useActionState`, shadcn/ui primitives from `@repo/ui`.

The selected organization is a cookie set by a server action (UI convenience, not
authorization; the API enforces org scope). The console has no login of its own, and
`apps/web/package.json` has no `typecheck` or `test` scripts yet.

## 9. Adding a feature

1. Add/extend domain types and invariants.
2. Add a versioned Zod schema in `contracts/v1` for any public surface and infer its type.
3. Add a port in `application/v1/ports` if a new external capability is needed.
4. Add a `createX(deps)` use case returning `x(input)`; expected outcomes are unions, faults
   throw `AppError`; tests use fakes in `application/testing`.
5. Implement the adapter in `db` or `integrations`, register it in
   `apps/api/src/composition.ts`.
6. Add the route in `apps/api/src/v1/routes`, mount it in `router.ts`, and use the shared
   auth/body helpers. Add route tests (auth, validation, outcome mapping, envelope).
7. For dashboard features, add `apps/web/features/v1/<feature>` with server client, actions,
   components; stay within contracts.
8. Update `docs/FULFILLMENT.md`, this file, and `changes.md`; update this learning guide when
   architecture/behavior changes materially.

## 10. Known limitations and verified gaps (2026-12-25)

- No durable background workflow layer: allocation/submission run synchronously in the intake
  or webhook request; no `packages/tasks`; WMS "events" are only external webhook calls (the
  mock WMS never emits events).
- The mock WMS is in-memory: submissions/stock vanish on restart; it dedupes by order id and
  returns `wms_<orderId>` for every group; no real WMS/3PL adapter or inventory reservations.
- Allocation is not reservation-aware; split distance heuristic is greedy nearest-first only
  when Mapbox is configured.
- Shipment selection quotes the whole order from the first planned group's warehouse; one
  shipment row per order; per-group (multi-parcel) rating/purchase not implemented.
- Carrier selection failures (no Shippo, no rates, quote/purchase error) do not create
  exception rows; only order events/logs/warnings exist, and the claim is still processed.
- `carrier_failed` and `wms_event_invalid` exception types are defined but never created;
  `exception_opened`/`exception_resolved` event types are never appended.
- Failed or crashed `webhook_events`/`wms_events` claims conflict on retry with the same id and
  are acknowledged as duplicates; there is no reclaim/retry/dead-letter flow. `attempts` is
  incremented but unused.
- Cancellation is permitted from any non-terminal status by `cancelOrder` (including
  `shipped`), although `ORDER_TRANSITIONS.shipped` only lists `delivered`; the transition rule
  is not consulted there.
- Shippo tracking webhooks are unsigned; trust relies solely on API re-fetch. Any caller with a
  tracking number can trigger re-fetches. No Shippo webhook claim table/idempotency.
- Resend notifications go to a single configured `NOTIFY_EMAIL`; no per-organization owners or
  customer emails. Notification failures are logged, not retried.
- `/shopify/install` is public (no authenticated caller); `shopifyOAuth` connector is unused;
  crashed `processing` pending installs are not swept.
- No user accounts/membership; shared static operator bearer token; the dashboard has no login.
- Validation/tooling gaps: webhook translation can bypass HTTP contract constraints (e.g.,
  empty address fields); no DB CHECK constraints on many enum/state columns; web has no
  `typecheck`/`test` scripts; api has no `lint`; db has no test script; dependency import rules
  are not enforced by lint; no DB integration test suite; no frozen v1 compatibility fixtures;
  `packages/integrations/package.json` still exports a non-existent `./tiktok-shop/v1`;
  `apps/api/src/routes/shopify.ts` imports unused `SHOPIFY_WEBHOOK_TOPICS`; `API_PORT` defaults
  to 3000 in code while `.env.example`/docs use 4000; `.env.example` and `turbo.json` list
  unused env names (Better Auth, TikTok, Trigger/3PL/Cloudinary/Google).
- `docs/NOTION-FULFILLMENT.md` notes TikTok remains in `ProviderKey` and the Notion reference
  page is otherwise historical; use this file and `docs/LEARNING-GUIDE.md` for current state.
