# Inventory subsystem specification (v1)

Status: implemented 2026-11-10. Provider: Shopify (first connector). Scope: inventory only —
orders, allocation, shipment planning and returns are intentionally out of scope.

## 1. Goal

Keep a **local, queryable projection of provider inventory** that is:

- **provider-neutral** — the domain and application layers never see a Shopify payload;
- **scoped** — every read and write is resolved through
  `(organizationId, provider, externalId)`, never a bare id;
- **eventually consistent** — a full sync replaces the projection, webhooks apply deltas;
- **idempotent** — duplicate webhook deliveries never apply twice;
- **auditable** — every sync attempt and quantity change leaves evidence.

## 2. Domain model

Pure types and invariants live in `@repo/domain` (`inventory.ts`, `sync.ts`, `webhook.ts`).

| Entity | Identity | Notes |
| --- | --- | --- |
| `OrganizationRecord` | `id`, unique `slug` | Top-level tenant. Channels belong to an organization. |
| `ChannelRecord` | global `(provider, externalId)`, owned by `organizationId` | Provider-agnostic channel registry. `externalId` is the Shopify shop domain. |
| `ChannelCredentials` | one per channel | Access token separated from the channel row. Never returned by the API. |
| `PendingInstallRecord` | `state` unique | Durable install intent created from the dashboard. `pending → processing → consumed/failed`; a newer install or explicit revoke moves `pending → revoked`. |
| `ProductRecord` | `(channel, externalId)` | External ids are normalised Shopify numeric ids. |
| `ProductVariantRecord` | `(channel, externalId)` | Carries `inventoryItemExternalId`, `sku`, `tracked`. |
| `LocationRecord` | `(channel, externalId)` | Warehouse/location the provider exposes. |
| `InventoryLevelRecord` | `(channel, inventoryItem, location)` | `available` is materialised from the provider; adjustments are recorded separately. |
| `SyncRunRecord` | `(channel, id)` | `running → succeeded | failed`; terminal states never transition again. |
| Webhook event | `(channel, deliveryId)` | Unique claim row; status `processing → processed | failed`. |

Key rules:

- `available` in an inbound Shopify payload is the value used; `computeAvailable` is only used
  when a provider returns named quantity sets.
- Adjustment history (`inventory_adjustments`) is append-only. A quantity write always records
  previous/new values, delta, reason, source, actor and optional note.
- Timestamps cross the domain as ISO-8601 strings; the database stores `timestamptz`.

## 3. Versioning

- Wire contracts: `@repo/contracts/v1` (`channel.schema.ts`, `inventory.schema.ts`,
  `webhook.schema.ts`).
- Use cases and ports: `@repo/application/v1`.
- Repositories: `@repo/db/repositories/v1`.
- Shopify connector: `@repo/integrations/shopify/v1`.
- HTTP: `apps/api/src/v1`.

A breaking change means a new `v2` sibling; `v1` stays behaviourally frozen.

## 4. Provider boundary

`@repo/application/v1` defines two ports:

```ts
interface InventorySource {
  fetchSnapshot({ scope }): Promise<InventorySnapshot>;
  fetchProductsPage({ scope, limit, cursor }): Promise<{ items; nextCursor }>;
  fetchLocationsPage({ scope, limit, cursor }): Promise<{ items; nextCursor }>;
  fetchInventoryLevelsPage({ scope, limit, cursor }): Promise<{ items; nextCursor }>;
  setAvailableLevel({ scope, inventoryItemExternalId, locationExternalId, available }): Promise<void>;
}

interface InventorySourceRegistry {
  get(provider: ProviderKey): InventorySource;
}

interface InventoryWebhookConnector {
  verify({ rawBody, headers }): Promise<
    { ok: true; value: VerifiedWebhook } | { ok: false; reason: string }
  >;
  parse({ rawBody, verified }): InventoryWebhookEvent;
}

// VerifiedWebhook = { provider, externalId, deliveryId, eventId, topic }
// The application resolves the owning organization from the channel registry.
```

`@repo/integrations/shopify/v1` implements these. Credentials are **injected** through a
`ShopifyCredentialsResolver`; the connector package never imports `@repo/db`.

Shopify API version is pinned in `config.ts` (`SHOPIFY_API_VERSION = "2026-10"`). Default OAuth
scopes: `read_products`, `read_inventory`, `write_inventory`, `read_locations`.

## 5. Full synchronisation

`syncInventory` (`packages/application/src/v1/use-cases/sync-inventory.use-case.ts`):

1. Resolve the channel scope; reject unknown or non-active channels.
2. Insert a `running` sync run.
3. Ask the provider for a complete `InventorySnapshot` (products/variants, locations, levels).
4. Replace the projection with a prune-by-marker strategy:
   - upsert every product/variant/location/level with `last_seen_sync_run_id = run.id`;
   - delete rows whose `last_seen_sync_run_id` is `NULL` or a different run.
5. Mark the run `succeeded` with counts.
6. On any failure, mark the run `failed`, store a short error code and rethrow.

The `last_seen_sync_run_id` marker is used instead of a transaction because the Neon HTTP
driver does not expose interactive transactions. Deletes run in dependency order
(levels → variants → products → locations) so correctness does not depend on cascades.

Trigger values: `manual`, `scheduled`, `webhook`, `install`.

## 6. Incremental webhooks

`POST /v1/webhooks/shopify` (public, HMAC-verified):

1. Read the **raw** body before parsing.
2. Verify `X-Shopify-Hmac-SHA256` with the channel-independent app secret, timing-safe.
3. Require `X-Shopify-Topic`, `X-Shopify-Shop-Domain`, `X-Shopify-Webhook-Id`.
4. Resolve the channel from `(provider, externalId)`; an unknown channel is acknowledged
   without writing a claim.
5. `INSERT … ON CONFLICT DO NOTHING RETURNING` into `webhook_events` on
   `(channel_id, delivery_id)`. No row ⇒ duplicate; acknowledge `200` without work.
6. Translate the topic into a neutral `InventoryWebhookEvent`.
7. Apply the delta, then mark the claim `processed` (or `failed` with an error code).

Supported topics:

| Topic | Effect |
| --- | --- |
| `inventory_levels/update`, `inventory_levels/connect` | Upsert level; record adjustment when changed |
| `inventory_levels/disconnect` | Delete level |
| `inventory_items/update` | Update variant `sku`/`tracked` |
| `products/create`, `products/update` | Upsert product + variants |
| `products/delete` | Delete product (cascades variants/levels) |
| `locations/create`, `locations/update` | Upsert location |
| `locations/delete`, `locations/deactivate` | Delete location (cascades levels) |
| `app/uninstalled` | Mark channel `uninstalled` |
| anything else | Acknowledged as `ignored` |

Unknown channels are rejected with `404` and logged. The unknown-topic case is a deliberate
`200` so adding a subscription does not produce retry storms.

## 7. Manual adjustment

`PATCH /v1/organizations/:organizationId/channels/:channelId/levels/:levelId`:

- Requires an integer `available`, a known `reason`, optional `note`, and explicit
  `applyToProvider` (default `false`).
- When `applyToProvider` is `true` the provider write happens **first**. If it fails, the local
  projection is not changed, so a failure cannot silently fork the two sources of truth.
- A successful write updates the level and appends an adjustment row.

## 8. HTTP surface (v1)

All operator routes require `Authorization: Bearer <OPERATOR_API_TOKEN>` in production. In
development the check is bypassed only when the token is unset.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness |
| `GET` | `/shopify/install?shop=…&org=…` | Create a pending install and redirect to Shopify with its state (public) |
| `GET` | `/shopify/callback` | Verify query HMAC, claim the matching pending install, exchange the code, persist channel + credentials (public) |
| `POST` | `/v1/webhooks/shopify` | Shopify webhook (HMAC, public; resolves channel by identity) |
| `GET` | `/v1/organizations` | List organizations |
| `POST` | `/v1/organizations` | Create an organization |
| `GET` | `/v1/organizations/:organizationId` | Organization detail |
| `GET` | `/v1/organizations/:organizationId/channels` | List channels |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId` | Channel detail |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/products` | Paginated products |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/locations` | Locations |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/levels?location=…` | Paginated local projection levels |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/shopify/products` | Paginated products read live from Shopify |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/shopify/locations` | Locations read live from Shopify |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/shopify/levels` | Inventory levels read live from Shopify |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/shopify/inventory` | Complete Shopify snapshot (products, locations, levels) |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/inventory/summary` | Totals, out-of-stock, low-stock |
| `GET` | `/v1/organizations/:organizationId/channels/:channelId/sync-runs` | Paginated sync history |
| `POST` | `/v1/organizations/:organizationId/channels/:channelId/sync` | Trigger a sync |
| `PATCH` | `/v1/organizations/:organizationId/channels/:channelId/levels/:levelId` | Adjust a level |

Success `{ data }` or `{ data, page }`; failure `{ error: { code, message, requestId } }`.

The Shopify OAuth flow is durable and cookie-free. `/shopify/install` is opened from the
dashboard and writes a `pending_installs` row containing the organization, shop, state, scopes,
redirect URI, request id and user agent, then redirects to Shopify. `/shopify/callback`:

1. verifies Shopify's query HMAC;
2. atomically claims the row matching `state` + `provider` + `shop` where `status = 'pending'`
   and `expires_at > now()`, moving it to `processing`;
3. exchanges the code for an offline token and connects the channel using the organization from
   the claimed row (never from the callback query);
4. completes the row as `consumed` and links the channel, or records `failed` with a reason.

Starting a newer install for the same organization and shop revokes older `pending` rows.
Authorization codes, HMACs and access tokens are never stored in `pending_installs`. No cookie
is required or set.

## 9. Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon/Postgres connection |
| `OPERATOR_API_TOKEN` | Bearer token for operator routes; required in production |
| `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` | OAuth app credentials |
| `SHOPIFY_WEBHOOK_SECRET` | HMAC secret for webhook verification |
| `SHOPIFY_APP_HOST` | OAuth host, e.g. `api.example.com` |
| `WEB_APP_URL` | Post-install redirect and CORS allow-list |
| `LOW_STOCK_THRESHOLD` | Default low-stock boundary (default `5`) |
| `API_PORT` | Bun server port (default `3000`) |

## 10. Adding another provider

1. Add the key to `PROVIDERS` in `@repo/domain`.
2. Extend `ChannelSchema`/`ProviderSchema` consumers only through that constant.
3. Implement `<provider>/v1/inventory.connector.ts` and `webhook.connector.ts` against the
   ports. Inject credentials; never import `@repo/db`.
4. Register the source in `apps/api/src/composition.ts`.
5. Add a versioned route or reuse the generic routes if the semantics match.
6. Add connector tests (HMAC, translation) and a fake source for application tests.

## 11. Known limitations / follow-up

- Shopify product variants and inventory levels are fetched with bounded nested page sizes and
  follow nested cursors when Shopify reports more. The outer page size is capped at 50 and the
  inner page size is derived so `outer × inner` stays within the query cost budget.
- Provider read routes are paginated with an opaque cursor; the snapshot route is intentionally
  unpaginated and should be used only for bounded catalogs.
- The OAuth callback does not trigger an initial sync; call `POST /sync` (or schedule one).
- `/shopify/install` is public: the pending row records the intent, but the caller is not
  authenticated. Add dashboard/operator authorization before production.
- A `pending_installs` row left in `processing` by a process crash is not swept automatically;
  add a cleanup job that expires stale claims.
- `replaceSnapshot` is not transactional on Neon HTTP; the prune marker makes it convergent,
  but a crash mid-run can leave a partial projection until the next run.
- Manual adjustments update provider then local; if the local write fails after a provider
  write, the next sync reconciles. This is visible in logs and sync history.
- Raw webhook payloads are not retained; only the delivery claim, topic and error code.
