# Current architecture and fulfillment lifecycle

Status: reflects the implemented V1 fulfillment slice as of 2026-12-11. The root
[`ARCHITECTURE.md`](../ARCHITECTURE.md) remains the long-range plan; this document describes the
code that exists now and how a request moves through it.

## 1. Repository map

```
apps/
  api/      Hono HTTP API, composition root, operator routes, OAuth and webhook entry points
  web/      Next.js dashboard (does not consume the order API yet)
packages/
  domain/         Pure entities, order transitions, errors, channel records
  contracts/      Versioned Zod wire schemas and inferred types
  application/    Versioned use cases and ports; no HTTP or provider payloads
  db/             Drizzle schema, migrations, versioned repository adapters
  integrations/   Shopify/TikTok Shop connectors and the mock WMS, behind application ports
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
- `integrations` never imports `db`; credentials and other state arrive through injected
  resolvers.

## 2. Versioning

- HTTP: `apps/api/src/v1/`, mounted under `/v1`.
- Wire schemas: `packages/contracts/src/v1/`.
- Use cases and ports: `packages/application/src/v1/`.
- Repositories: `packages/db/src/repositories/v1/`.
- Connectors: `packages/integrations/src/shopify/v1/`,
  `packages/integrations/src/tiktok-shop/v1/`, `packages/integrations/src/wms/v1/`,
  `packages/integrations/src/shippo/v1/` (rates/labels/tracking),
  `packages/integrations/src/mapbox/v1/` (geocoding + driving distance), and
  `packages/integrations/src/resend/v1/` (email).

A behavior or payload change that existing consumers must not see gets a `v2` sibling. Database
migrations are independent of API versions and are additive/backward-compatible first.

## 3. Runtime composition

`apps/api/src/app.ts` builds a Hono app, installs request-id/CORS/error middleware, mounts the
public Shopify and TikTok Shop OAuth routes, and mounts the versioned `/v1` router.

`apps/api/src/composition.ts` is the only wiring point:

1. Create the Neon/Drizzle database handle.
2. Create repositories (organizations, channels, pending installs, orders, warehouses,
   exceptions, WMS event claims, webhook claims).
3. Create the `createMockWms()` implementation of the `WarehouseManagementSystem` port.
4. Create optional real adapters when their env is configured: Shippo
   (`SHIPPO_API_TOKEN`), Mapbox distances (`MAPBOX_ACCESS_TOKEN`), and Resend notifications
   (`RESEND_API_KEY` + `NOTIFY_EMAIL`). Without them, allocation runs without distances, labels
   cannot be purchased, and notifications are no-ops.
5. Build the use cases with repositories, ports, clock, logger, and `WMS_WAREHOUSE_ID`.
6. Build the Shopify/TikTok Shop webhook connectors and the WMS webhook verifier.
7. Return the container stored on the Hono context.

`WMS_WAREHOUSE_ID` defaults to `mock-warehouse`. `WMS_WEBHOOK_SECRET` is required because the WMS
webhook is a public write boundary.

## 4. Order model

Order statuses and transitions live in `packages/domain/src/order.ts`:

```
received ──► submitted ──► accepted ──► picking ──► packed ──► shipped ──► delivered
    │             │            │           │          │
    └─────────────┴────────────┴───────────┴──────────┴────► cancelled / failed
```

- `shipped` only moves to `delivered`; terminal states have no outgoing transitions.
- Sources are `api`, `shopify`, and `tiktok`.
- Money is stored as integer cents.
- Orders are idempotent on `(organization_id, source, external_order_id)`.
- Every status change appends an `order_events` row.

## 5. Request lifecycle

### 5.1 Operator order intake

`POST /v1/orders`

1. `router.ts` applies `requireOperator` (bearer `OPERATOR_API_TOKEN`; in development an absent
   token authenticates as `dev`).
2. `CreateIngestOrdersRequestSchema` validates the body, including a single order or a batch of
   up to 100.
3. `ingestOrders` verifies the organization exists, creates each order with `createIfAbsent`,
   appends a `received` event for new orders, and optionally submits to the WMS.
4. Submission moves `received → submitted` and records `wmsOrderId`; a WMS rejection moves the
   order to `failed` and opens an exception.
5. The response contains per-order `{ kind: created|duplicate, order, submission }` results.

Other operator routes:

- `GET /v1/orders?organizationId=…` lists orders with optional `status` and offset paging.
- `GET /v1/orders/:orderId?organizationId=…` returns the order, events, and shipment.
- `POST /v1/orders/:orderId/submit` retries submission for a `received` order.
- `POST /v1/orders/:orderId/cancel` cancels locally and, when a WMS order exists, asks the WMS
  first.
- `GET /v1/exceptions?organizationId=…` lists open/resolved/dismissed exceptions.
- `POST /v1/exceptions/:exceptionId/resolve` closes an open exception.

### 5.2 Shopify order webhook

`POST /v1/webhooks/shopify` (public, HMAC-verified):

1. Read the raw body before parsing.
2. Verify `X-Shopify-Hmac-SHA256` with `SHOPIFY_WEBHOOK_SECRET`, timing-safe.
3. Resolve the channel from `(provider, externalId)`.
4. Claim `(channel_id, delivery_id)` atomically in `webhook_events`.
5. Translate `orders/create` and `orders/updated` into `order_upserted`; `orders/cancelled` and
   `orders/delete` into `order_cancelled`; `app/uninstalled` into `channel_uninstalled`.
6. Ingest and submit new orders, or cancel a known order by external id. Cancellations for
   unknown orders open an `unknown_order` exception and are acknowledged.
7. Mark the claim `processed` or `failed`; duplicates are acknowledged without work.

### 5.3 TikTok Shop order webhook

`POST /v1/webhooks/tiktok` (public, HMAC-verified):

1. Read the raw body before parsing.
2. Verify the `Authorization` header as HMAC-SHA256 hex of `appKey + rawBody`, timing-safe.
3. Resolve the channel from the payload `shop_id`.
4. Claim `(channel_id, delivery_id)` atomically, where the delivery id is `tts_notification_id`.
5. Type `1` (order status change) is translated:
   - a cancelled status becomes `order_cancelled`;
   - otherwise the connector calls the injected `TikTokShopOrderFetcher`, if configured.
6. Without a fetcher, order status changes are acknowledged as `ignored` with the topic
   `order_fetch_not_configured`. Cancellations still work because they need only the order id.
7. Mark the claim `processed` or `failed`; duplicates are acknowledged without work.

### 5.4 Allocation and carrier selection

1. `ingestOrders` (or `POST /v1/orders/:orderId/allocate`) calls `allocateOrder`:
   - lists active warehouses, queries WMS stock per SKU, and resolves driving distances
     (when a Mapbox token is configured);
   - selects the plan with the fewest groups, then the lowest total distance;
   - persists the plan and appends an `allocated` event.
   With no warehouses configured, the order falls back to the default warehouse.
2. `submitOrder` submits each planned group to the WMS as its own WMS order
   (`wms_<orderId>` for the first group).
3. When the WMS reports `packed`, `selectShipment` quotes Shippo rates for the first group's
   warehouse, selects a rate by the order's `shippingPreference` (`cheapest`/`fastest`/
   `balanced`), purchases the label, and stores the shipment as `label_created`. If Shippo is
   not configured or the purchase fails, a `carrier_failed` exception is recorded and the WMS
   event is still acknowledged.
4. Notifications are sent on label creation, WMS `shipped`, and `delivered` (Resend; no-op
   without configuration).

### 5.5 WMS webhook

`POST /v1/webhooks/wms` (public, HMAC-verified):

1. Verify `X-WMS-Signature` as HMAC-SHA256 hex of the raw body with `WMS_WEBHOOK_SECRET`.
2. Validate the discriminated payload in `WmsEventPayloadSchema`.
3. `applyWmsEvent` claims `(organization_id, event_id)` in `wms_events`.
4. Validate the transition against `ORDER_TRANSITIONS`.
5. Apply the status change, append an order event, and for `shipped`/`delivered` upsert the
   shipment with carrier/tracking data.
6. Mark the claim `processed` or `failed`. Duplicate event ids return `duplicate`; invalid
   transitions open an `invalid_transition` exception.

A successfully accepted webhook is not a successfully completed fulfillment operation. The
response acknowledges the event; the persisted order/shipment state is the source of truth.

### 5.6 Shippo tracking webhook

`POST /v1/webhooks/shippo` (public, **unsigned**):

1. Parse the payload to extract a tracking number only.
2. Look the shipment up by tracking number through `applyTrackingWebhook`.
3. Re-fetch the tracking status from the Shippo API — an untrusted body can never set state.
4. `DELIVERED` moves the order `shipped → delivered` (CAS) and upserts the shipment;
   `FAILURE` marks the shipment `exception`; other statuses map to `in_transit`.

## 6. Error handling

- Expected business outcomes are `kind`-tagged unions returned by use cases.
- Faults throw `AppError` with a stable code, a client-safe `publicMessage`, and a detailed
  printed form: `message` (and therefore stack traces, `toString()` and `JSON.stringify`)
  includes `code=<code> retryable=<bool>`, the `context` fields, and the cause chain, so faults
  are diagnosable from logs alone. API responses only ever carry `publicMessage`.
- `apps/api/src/lib/errors.ts` maps codes to HTTP statuses and returns
  `{ error: { code, message, requestId } }`.
- Provider transport, signature, and Zod failures are translated at the integration boundary
  into `AppError` with context such as `provider`, `operation`, `reason`, or `issues`. Secrets,
  tokens, and full customer payloads are never logged.
- Logs use the injected `Logger`; request failures include the request id and safe metadata.

## 7. Database and tenancy

- `organizations` own `channels`; channels are globally unique on `(provider, external_id)`.
- `orders` are unique on `(organization_id, source, external_order_id)`.
- `warehouses` belong to an organization and provide the addresses used for allocation and
  shipping quotes.
- `order_items`, `order_events`, and `shipments` cascade from the order.
- `order_exceptions` belongs to an organization and optionally an order.
- `wms_events` is unique on `(organization_id, event_id)` and cascades from the order.
- `webhook_events` has a unique `(channel_id, delivery_id)` claim.
- Every order/exception repository method requires the owning organization id; a bare order id
  cannot cross a tenant boundary.
- Migrations live in `packages/db/drizzle/`; the fulfillment migrations are
  `20261211094506_even_human_robot` and `20261215052444_mixed_bishop`.

## 8. Adding a feature

1. Add/extend domain types and invariants.
2. Add a versioned Zod schema in `contracts/v1` and infer its type.
3. Add a port in `application/v1/ports` if an external capability is needed.
4. Add a `createX(deps)` use case returning `x(input)`; expected outcomes are unions, faults
   throw `AppError`.
5. Implement the adapter in `db` or `integrations` and register it in
   `apps/api/src/composition.ts`.
6. Add the route in `apps/api/src/v1/routes`, mount it in `router.ts`, and use the shared
   auth/body helpers.
7. Add focused tests: domain rules, contract parsing, use case behavior, connector translation,
   and route auth/scope/envelope.
8. Update `docs/FULFILLMENT.md`, this file, and `changes.md`.

## 9. Known limitations

- The mock WMS is in-memory: submissions and its seeded stock vanish on restart. WMS order ids
  are derived as `wms_<orderId>`.
- Shipment selection quotes rates for the whole order from the first planned group's warehouse;
  per-group (multi-parcel) rating and label purchase are not implemented yet.
- Shippo tracking webhooks are unsigned and trusted only through API re-fetches.
- Resend notifications go to a single configured `NOTIFY_EMAIL`; customer-facing emails are
  not implemented.
- Order submission is synchronous inside the ingest request. Durable background workflows,
  retries, and partial-failure recovery are not implemented yet.
- TikTok order ingestion requires a `TikTokShopOrderFetcher`; the composition root does not
  configure one yet, so non-cancellation TikTok status changes are ignored.
- A WMS event claimed as `processing` that crashes before completion blocks the same `eventId`
  as a duplicate on retry. Operators must reconcile or use a new event id.
- `/shopify/install` and `/tiktok/install` are public; the pending row records intent but does
  not authenticate the dashboard caller.
- `processing` pending installs left by a crash are not swept automatically.
- No database integration test suite and no live Shopify/TikTok Shop/WMS end-to-end test exist.
- Warehouse allocation, consolidation, carrier selection, tracking ingestion, notifications,
  dashboard fulfillment UI, and returns are not implemented yet.
