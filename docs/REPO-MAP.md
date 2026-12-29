# Repository map — how everything connects

Status: verified against the working tree on 2026-12-25 (includes the uncommitted 2026-12-22/23
provider fixes, dark shadcn console, and Shopify webhook registration). New here? Start with
[`docs/LEARNING-GUIDE.md`](./LEARNING-GUIDE.md) (published in Notion as "Engineering Learning
Path — Fulfillment Platform" under "Fulfillment Automation"). For the long-range plan see
[`ARCHITECTURE.md`](../ARCHITECTURE.md); for stage-by-stage flow see
[`docs/ARCHITECTURE.md`](./ARCHITECTURE.md); for the API surface see
[`docs/FULFILLMENT.md`](./FULFILLMENT.md); for history see [`changes.md`](../changes.md).

---

## 1. The one-paragraph version

`apps/api` (Hono) receives requests. A route validates the payload with a Zod schema from
`packages/contracts`, then calls a **use case** from `packages/application/v1`. Use cases are
pure orchestration: they depend only on **ports** (interfaces) and **domain rules**. The concrete
implementations of those ports live in `packages/db` (Drizzle/Postgres) and
`packages/integrations` (Shopify, the mock WMS, Shippo, Mapbox, Resend). Only
`apps/api/src/composition.ts` knows the concrete implementations — it builds every dependency and
injects it into every use case. That is the whole architecture.

```
HTTP route (apps/api/src/v1/routes)
  │  validates with contracts/v1 schemas
  ▼
use case (packages/application/v1/use-cases)          ◄── you add business logic here
  │  depends on ports (packages/application/v1/ports)    and rules from packages/domain
  ▼
port implementations
  ├── packages/db (Drizzle repositories)
  └── packages/integrations (provider adapters)
        all wired in apps/api/src/composition.ts
```

**Dependency rules (enforced by imports, not tooling):**

- `domain` imports nothing from the workspace.
- `application` imports only `domain`.
- `db` and `integrations` may import `application` (port + use-case types) and `domain`.
- `contracts` imports `domain` + zod only; `apps/api` imports everything.
- `integrations` never imports `db` (credentials/state arrive via injected resolvers).

**Everything is versioned by folder:** `v1` everywhere (`apps/api/src/v1`, `contracts/src/v1`,
`application/src/v1`, `db/repositories/v1`, `integrations/*/*/v1`). New behaviour that must not
break v1 goes in a `v2` sibling.

---

## 2. Package-by-package map

### 2.1 `packages/domain` — types and rules, zero dependencies

| File | Contents |
| --- | --- |
| `order.ts` | The order model. `ORDER_STATUSES` + `ORDER_TRANSITIONS` (the lifecycle state machine, `canTransitionOrder`), `SHIPPING_PREFERENCES`, money-as-cents records (`OrderRecord`, `OrderItemRecord`, `ShipmentRecord`, `OrderExceptionRecord`), `FulfillmentPlanRecord` (per-warehouse groups), `ShippingRateRecord`, event/exception/WMS-event type unions, `ShippingAddressRecord`. |
| `warehouse.ts` | `WarehouseRecord` (id, org, name, address, active). |
| `channel.ts` / `channel-record.ts` | `ProviderKey` (`shopify`; `tiktok` remains a valid provider value for future re-integration), `ChannelIdentity`, tenant-safe `ChannelScope` (`organizationId+provider+externalId`), `ChannelRecord`, `ChannelCredentials`. |
| `organization.ts`, `pending-install.ts`, `webhook.ts` | Tenant records and the pending-OAuth-install state machine. |
| `errors/app-error.ts` | `AppError` — the ONLY error type thrown across boundaries. Carries `code` (11 stable codes), `retryable`, `context`. Its printed `message` includes code + retryable + sorted `key=value` context + cause chain; `publicMessage` is the generic client-safe text used by the API envelope; `toJSON()` for structured logs. |
| `assert-never.ts` | Exhaustiveness helper for discriminated unions. |
| `index.ts` | The single export surface (`@repo/domain`). |

### 2.2 `packages/contracts/src/v1` — wire schemas (Zod), one file per area

| File | Exports (all `*Schema` + inferred `*` types) |
| --- | --- |
| `envelope.schema.ts` | `PageQuerySchema`, `CursorPageQuerySchema`, `PageSchema`, `ErrorBody` — shared request/response plumbing. |
| `channel.schema.ts` | Organization/channel/params schemas used by the org routes and OAuth routes (`OrganizationParamsSchema`, `ChannelParamsSchema`, `CreateOrganizationRequestSchema`…). |
| `order.schema.ts` | The whole order surface: `ShippingAddressSchema`, `OrderItemInputSchema`, `IngestOrdersRequestSchema`, `OrderSchema` (response, includes `fulfillmentPlan`), `OrderParamsSchema`, `OrderListQuerySchema`, `GetOrderQuerySchema`, `AllocateOrderRequestSchema`, `SubmitOrderRequestSchema`, `CancelOrderRequestSchema`, exception list/resolve schemas, and the discriminated `WmsEventPayloadSchema`. |
| `warehouse.schema.ts` | `WarehouseSchema`, `CreateWarehouseRequestSchema`, list response. |
| `webhook.schema.ts` | `WebhookAckSchema` (`processed`/`duplicate`/`ignored`) and `ShippoWebhookPayloadSchema` (permissive — Shippo webhooks are unsigned, the payload only names a tracking number). |
| `contracts.test.ts` | Parsing/normalization tests for all of the above. |

### 2.3 `packages/application/src/v1` — ports + use cases (the business layer)

**Ports** (`ports/*.port.ts`) — interfaces the outside world must implement:

| Port | Who implements it |
| --- | --- |
| `organization/channel/pending-install/webhook-event.repository.port` | `packages/db` |
| `order.repository.port` | `packages/db` (also `Page<T>`, `CreateOrderInput`, `TransitionOrderInput` CAS transition, `UpsertShipmentInput`, `SaveOrderPlanInput`, `findShipmentByTracking`) |
| `exception.repository.port`, `wms-event.repository.port` | `packages/db` |
| `warehouse.repository.port` | `packages/db` |
| `warehouse-management-system.port` | mock WMS in `integrations/wms` (`submitOrder`, `cancelOrder`, `fetchAvailability`) |
| `order-webhook.port` | Provider order-webhook connectors (`verify` → `parse` → neutral `OrderWebhookEvent`; currently implemented by Shopify only) |
| `distance-service.port` | Mapbox (`distance({origin,destination}) → {km}`) |
| `shipping.port` | Shippo (`quote`, `purchaseLabel`, `fetchTracking`) |
| `notification-sender.port` | Resend (or the no-op sender) |
| `clock.port`, `logger.port`, `id-generator.port` | `apps/api/src/lib/adapters.ts` / fakes |

**Use cases** (`use-cases/*.use-case.ts`) — every one is a `createX(deps): x(input)` factory,
input/output are explicit interfaces, expected outcomes are `kind`-tagged unions, faults throw
`AppError`:

| Use case | Responsibility |
| --- | --- |
| `ingest-orders` | Verify org exists → `orders.createIfAbsent` (idempotent on org+source+externalId) → `received` event → run `allocateOrder` (skips to default warehouse if no warehouses configured; opens an `allocation_failed` exception on `insufficient_stock`) → `submitOrder`. |
| `allocate-order` | List active warehouses → `wms.fetchAvailability` per SKU → optional distances → candidates: every full-warehouse option + one nearest-first greedy split → select fewest groups then lowest distance → `orders.savePlan` + `allocated` event. |
| `submit-order` | CAS transition `received → submitted` via `orders.transition`; submits each planned group to the WMS (first group's `wmsOrderId` becomes the order's), saves per-group WMS ids back into the plan; WMS rejection/failure → `failed` + exception. |
| `cancel-order` | Cancels at the WMS first (when submitted), then CAS → `cancelled`; WMS refusal → `cancellation_failed` exception. |
| `apply-wms-event` | Claims `(organizationId, eventId)` in `wms_events` → validates the transition → CAS status change + order event → `shipped`/`delivered` upsert the shipment → `packed` triggers `selectShipment` → `shipped`/`delivered` send notifications → mark claim processed/failed. |
| `select-shipment` | Idempotent (skips if tracking exists) → quote Shippo → pick rate by `shippingPreference` (`balanced` = cost + $10/day) → purchase label → `upsertShipment` as `label_created` → notify. Failures return `carrier_failed`/`shipping_unavailable` and append an order event on quote/purchase errors; they never throw and do not create an exception row. |
| `apply-tracking-update` / `apply-tracking-webhook` | Resolve shipment by tracking number → re-fetch status from Shippo (untrusted webhook) → `delivered` does CAS `shipped → delivered` + shipment + notification; `exception` marks the shipment; other → `in_transit`. |
| `apply-order-webhook` | Channel lookup by provider+externalId → claim `(channelId, deliveryId)` in `webhook_events` → ingest upserts / cancels / uninstall handling → mark processed; unknown-order cancellations open an exception. |
| `list-orders`, `get-order`, `list-exceptions`, `resolve-exception` | Scoped reads; `get-order` returns order + events + shipment. |
| `create-organization`, `get-organization`, `list-organizations`, `connect-channel`, `get-channel`, `list-channels` | Tenant + channel plumbing. |
| `create/claim/complete/fail-pending-install` | Durable OAuth install intent; claim is a one-shot atomic `pending → processing`. |
| `errors.ts` | `describeFault(error)` → `AppError` code (log-safe). |

**Testing** (`testing/fakes.ts`, exported as `@repo/application/testing`): `createFixedClock`,
`createCapturingLogger`, `createSequentialIdGenerator`, and fakes for every repository plus
`createFakeWms` (records calls, configurable `stock` map, default stock 10),
`createFakeShippingProvider` (scriptable rates/labels/tracking + call records),
`createFakeNotificationSender`, `createFakeWarehouseRepository`. All use-case tests run against
these — no DB or network needed.

### 2.4 `packages/db` — Drizzle schema + repositories

**Schema** (`schema/*.ts`, barrel `schema.ts` for drizzle-kit):

`organizations` → `channels` (unique `provider+external_id`) → `channel_credentials` (never
exposed) ; `pending_installs` (unique `state`, status lifecycle, expiry) ;
`webhook_events` (unique `channel_id+delivery_id`) ;
`orders` (unique `organization_id+source+external_order_id`, `shipping_preference`,
`fulfillment_plan` jsonb) → `order_items`, `order_events` (append-only), `shipments` (unique
`order_id`) ; `order_exceptions` (org-scoped queue) ; `wms_events` (unique
`organization_id+event_id`) ; `warehouses` (org-scoped, address jsonb).

Migrations in `drizzle/<timestamp>/` — `20261130…solid_kronos` (orgs/channels + legacy copy),
`20261130…brainy_alice` (pending installs), `20261211…even_human_robot` (fulfillment tables,
drops inventory), `20261215…mixed_bishop` (warehouses + order columns). Regenerate with
`bun run db:generate` in `packages/db` (additive; API versions never imply migrations).

**Repositories** (`repositories/v1/*.repository.ts`): scope-first (org id required everywhere),
rows never leave the package (`mappers.ts` converts to domain records), constraints carry the
invariants (`ON CONFLICT DO NOTHING RETURNING` for claims/idempotent inserts; CAS
`UPDATE … WHERE status = ANY(from) RETURNING` for transitions). No interactive transactions —
the Neon HTTP driver has none. `scope.ts` resolves a `ChannelScope` to an internal channel id.

### 2.5 `packages/integrations` — one folder per provider, each with `config.ts` + `index.ts`

| Folder | Files | Role |
| --- | --- | --- |
| `shopify/v1` | `config`, `oauth.connector`, `graphql`, `webhook.connector` (+provider-schema/translate), `webhook-registration`, `index` | OAuth helpers (`createShopifyOAuthConnector`, `assertShopDomain`, `SHOPIFY_DEFAULT_SCOPES`), the HMAC-verified order webhook connector (`orders/create|updated|cancelled|delete`, `app/uninstalled`) producing neutral `OrderWebhookEvent`s, and `registerShopifyWebhooks` (POSTs the five webhook topics to the shop during OAuth callback; 422 "already been taken" counts as already registered). Note: the OAuth connector is constructed in composition but the callback route exchanges the token directly and does not call it. |
| `wms/v1` | `mock-wms.ts`, `webhook.ts`, `index` | The mock warehouse system: in-memory submitted/cancelled map, `fetchAvailability` (seedable stock, default 10, `rejectWarehouseId` knob), derives `wms_<orderId>`; plus the HMAC verifier for `POST /v1/webhooks/wms` (`createWmsWebhookVerifier`, `X-WMS-Signature` = hex HMAC of raw body). **This is the port's only implementation — replace it here to go real.** |
| `shippo/v1` | `config`, `client`, `provider-schema`, `translate`, `shipping-adapter`, `index` | Real rates/labels/tracking. `createShippoRuntime(token)` → `createShippoShippingProvider(runtime)`; responses validated with Zod; error translation (`429`→`rate_limited`, `401/403`→`unauthenticated`, else `dependency_failed`). Parcel dims/weight are constants in `config.ts`. |
| `mapbox/v1` | `config`, `distance-service`, `index` | `createMapboxDistanceService(createMapboxRuntime(token))`: geocode both addresses → directions-matrix → km. |
| `resend/v1` | `sender.ts`, `noop.ts`, `index` | `createResendNotificationSender(createResendRuntime(key, from, to))` — single static recipient; `createNoopNotificationSender(logger)` when unconfigured. |

Every adapter is tested with an injected fake `fetch` — no live calls in tests.

### 2.6 `apps/api` — the HTTP edge

| File | Role |
| --- | --- |
| `index.ts` | `Bun.serve` entry; loads env, creates the JSON logger, calls `createApp`. |
| `env.ts` | Zod-validated env (`loadEnv`); production fails closed without `OPERATOR_API_TOKEN`. |
| `composition.ts` | **The wiring point.** Creates the DB handle + all repositories, the mock WMS, optional real adapters (Shippo/Mapbox/Resend when their env vars exist), builds every use case with its deps, returns the `Container` (stored on the Hono context). |
| `app.ts` | Middleware chain: request-id → CORS → `/health` → public Shopify OAuth routes (`/shopify/*`) → `/v1` router; `onError`/`notFound` handlers. |
| `lib/errors.ts` | Maps `AppError.code` → HTTP status; the envelope is `{ error: { code, message: publicMessage, requestId } }`; logs `request.failed` with `errorContext`. |
| `lib/auth.ts` | `requireOperator` — bearer `OPERATOR_API_TOKEN`; in development an absent token authenticates as `dev`. Webhooks and OAuth never pass through it. |
| `lib/adapters.ts` | `systemClock`, `systemIds`, `createJsonLogger` (single-line JSON to stdout). |
| `lib/types.ts` | `AppEnv` Hono variables (`requestId`, `env`, `container`, `operator`). |
| `v1/router.ts` | Mounts `/webhooks` (public) and the `requireOperator`-guarded org/order/exception/warehouse routes. |
| `v1/params.ts` | `parseBody(schema, value)` → throws `validation_failed`. |
| `v1/routes/orders.ts` | `POST /v1/orders` (intake→ingest), `GET /v1/orders`, `GET /v1/orders/:orderId`, `POST …/allocate`, `POST …/submit`, `POST …/cancel`, and the exception routes (`GET /v1/exceptions`, `POST …/resolve`). Maps outcome unions to HTTP (200 / 201 / 404 / 409 / 502). |
| `v1/routes/organizations.ts` | Org + channel reads. |
| `v1/routes/warehouses.ts` | `POST/GET /v1/organizations/:organizationId/warehouses`. |
| `v1/routes/webhooks.ts` | `POST /v1/webhooks/shopify` (HMAC), `POST /v1/webhooks/wms` (HMAC), `POST /v1/webhooks/shippo` (unsigned → verify-by-refetch). All ack with `WebhookAckSchema` statuses. |
| `routes/shopify.ts` | Public OAuth install/callback flow: create pending install → redirect → claim by state + query HMAC → exchange token → `connectChannel` → consume install; failures recorded on the install. |

### 2.7 `apps/web` — the operator console (Next.js 16)

Full details in `apps/web/ARCHITECTURE.md`. Structure: `app/(console)/` thin route shells with
`<Suspense>`-wrapped async data sections (`await connection()` = request-time only under
`cacheComponents`); features in `features/v1/{orders,exceptions,warehouses,organizations}` each
with `api/*.server.ts` (one function per endpoint, responses parsed with contracts schemas),
`actions.ts` (`'use server'` mutations + `revalidatePath`), and client form components. The
server-only `lib/api-client.ts` calls the Hono API with the server-held `OPERATOR_API_TOKEN`;
the selected organization is a cookie set by a server action. Pages: order list (status
filters), new order intake, order detail (plan/shipment/events + allocate/submit/cancel
actions), exception queue with resolve/dismiss, warehouse list + create.

---

## 3. Configuration — what turns what on

Env is defined once in `apps/api/src/env.ts`, mirrored in `turbo.json`
(`globalPassThroughEnv`) and `apps/api/.env.example`.

| Variable | Required | Effect if missing |
| --- | --- | --- |
| `DATABASE_URL` | yes | API cannot start. |
| `SHOPIFY_CLIENT_ID` / `_SECRET` / `SHOPIFY_WEBHOOK_SECRET` | yes | Shopify OAuth/webhooks fail. |
| `WMS_WEBHOOK_SECRET` | yes | WMS webhook rejects everything. |
| `WMS_WAREHOUSE_ID` | no (default `mock-warehouse`) | Fallback warehouse when no plan/warehouse is set. |
| `SHOPIFY_APP_HOST` | no (default `localhost:${API_PORT}`) | Passed to the unused OAuth connector today. |
| `SHOPIFY_WEBHOOK_BASE_URL` | no (falls back to `WEB_APP_URL`) | Base URL used during OAuth callback to register Shopify webhook topics; missing both values fails the callback with `unsupported`. |
| `API_PORT` | no (code default `3000`; `.env.example` uses `4000`) | API listen port. |
| `OPERATOR_API_TOKEN` | required in production; optional in dev | Dev requests authenticate as `dev`. |
| `SHIPPO_API_TOKEN` | no | No rates/labels; `packed` orders keep no shipment. No exception row is created; `selectShipment` returns `shipping_unavailable`/`carrier_failed` and logs/appends an order event on failure. |
| `MAPBOX_ACCESS_TOKEN` | no | No distances; only single-warehouse allocation, no split candidate. |
| `RESEND_API_KEY` + `NOTIFY_EMAIL` (+`NOTIFY_FROM_EMAIL`) | no | Notifications become a logged no-op. `NOTIFY_EMAIL` is one static ops inbox — **not** per-org (no user registry exists yet). |
| `WEB_APP_URL` | no | CORS allowlist + OAuth redirect target. |

Scripts: root `bunx turbo run typecheck test lint`; `packages/db`: `db:generate`, `db:migrate`,
`db:push` (local only). Tests: `bun test` per package; use-case tests use only the fakes.

Verified tooling gaps (2026-12-25): `apps/web` has no `typecheck`/`test` script (Turbo skips it),
`apps/api` has no `lint` script, `packages/db` has no test script, and dependency-direction lint
rules are not configured in `packages/eslint-config`. Current checks: typecheck 7 tasks green;
tests 77 pass (domain 12, contracts 11, application 19, integrations 16, api 19); lint 2 tasks
(web, ui). No database integration test suite exists.

---

## 4. The end-to-end flows (function level)

### 4.1 API intake → fulfillment

```
POST /v1/orders  (requireOperator)
  orders.ts: parse IngestOrdersRequestSchema
  → ingestOrders (ingest-orders.use-case)
      organizations.findById → orders.createIfAbsent  [unique org+source+externalOrderId]
      → appendEvent "received"
      → allocateOrder (allocate-order.use-case)
          warehouses.list → wms.fetchAvailability → distances?.distance
          → orders.savePlan(plan) → appendEvent "allocated"
      → submitOrder (submit-order.use-case)
          wms.submitOrder per plan group → orders.transition(received→submitted, CAS)
          → orders.savePlan(with wmsOrderIds) → appendEvent "submitted"
  → 201 { data: { results: [{ kind: created|duplicate, order, submission }] } }
```

### 4.2 WMS progress → shipment → tracking

```
POST /v1/webhooks/wms  (X-WMS-Signature hex HMAC; wms/v1/webhook.ts verifies + validates WmsEventPayloadSchema)
  webhooks.ts → applyWmsEvent (apply-wms-event.use-case)
      wmsEvents.claim [unique org+eventId] → orders.transition (CAS per ORDER_TRANSITIONS)
      → appendEvent → shipped/delivered: orders.upsertShipment
      → packed: selectShipment (select-shipment.use-case)
          shipping.quote → pick by shippingPreference → shipping.purchaseLabel
          → orders.upsertShipment(label_created) → notifications.send
      → shipped/delivered: notifications.send
  → ack processed|duplicate|ignored

POST /v1/webhooks/shippo  (unsigned; body only names a tracking number)
  webhooks.ts → applyTrackingWebhook (apply-tracking-webhook.use-case)
      orders.findShipmentByTracking → applyTrackingUpdate (apply-tracking-update.use-case)
          shipping.fetchTracking  ← the ONLY trusted source of state
          delivered: orders.transition(shipped→delivered, CAS) + shipment + notification
  → ack processed|ignored
```

### 4.3 Channel order webhooks

```
POST /v1/webhooks/shopify
  connector.verify(rawBody, headers)      ← HMAC X-Shopify-Hmac-SHA256 base64 over the raw body
  connector.parse(rawBody, verified)      ← neutral OrderWebhookEvent
  → applyOrderWebhook (apply-order-webhook.use-case)
      channels.findByProviderExternalId → webhookEvents.claim [unique channel+deliveryId]
      → order_upserted: ingestOrders(submitToWms: true) | order_cancelled: cancelOrder
        | channel_uninstalled: markUninstalled | unknown order cancellation: exception
  → ack processed|duplicate|ignored (404 only when the channel is unknown)
```

### 4.4 OAuth install (both providers)

```
GET /shopify/install  (public)
  createPendingInstall [unique state, expiry, revokes older pending for same shop] → redirect
GET /shopify/callback
  claimPendingInstall [one-shot pending→processing; shopify also verifies query HMAC]
  → exchange code for token → connectChannel
  → connectChannel → completePendingInstall [consumed] ; failures → failPendingInstall
```

---

## 5. Conventions to follow when adding anything

1. **Rule** — put it in `domain` (types, transitions, invariants) or a use case. Never in a
   route, a repository, or a connector.
2. **Contract** — add a Zod schema in `contracts/src/v1/<area>.schema.ts`, export it, infer the
   type. The schema is the type.
3. **Capability** — external dependency? Add a port in `application/src/v1/ports/`, implement it
   in `db` or a new `integrations/<provider>/v1/` (config + client + provider-schema +
   translate + adapter + index), validate untrusted responses with Zod, translate errors to
   `AppError`.
4. **Use case** — `createX(deps)` factory; inputs/outputs explicit; outcomes as `kind` unions;
   faults `AppError(code, { context })`; time via `Clock`; persistence via ports only.
5. **HTTP** — add a route under `apps/api/src/v1/routes/`, validate with the contract schema,
   call the use case, map outcome unions to HTTP. Mount it in `v1/router.ts`.
6. **Wire it** — everything is assembled in `apps/api/src/composition.ts` only.
7. **Test** — fakes in `application/src/testing/fakes.ts` (add one for any new port), then:
   contract parse tests, use-case tests, adapter tests with fake `fetch`, route tests.
8. **Docs + history** — update the relevant `ARCHITECTURE.md`, `docs/FULFILLMENT.md`, and
   append to `changes.md`.

Versioning: anything a consumer depends on that changes shape or behaviour gets a `v2` sibling;
DB migrations are independent and additive.

---

## 6. What is NOT built yet (build next, in rough order)

1. **Background workflows** (AGENTS stage 3): submission/allocation currently run synchronously
   inside the request and `packages/tasks` does not exist yet (nor do `packages/auth` or
   `packages/env` referenced by the plan). Introduce durable job execution with retries and
   explicit workflow states; this also gives failed/stuck webhook claims a retry path.
2. **Real WMS** (stage 4): implement `WarehouseManagementSystem` beyond the mock
   (`packages/integrations/src/wms/v1/mock-wms.ts` is the swap point); ShipBob/ShipHero/SP-API need a
   real 3PL contract. Also a real inventory model with reservations (the mock's `defaultStock=10`
   is not one).
3. **Allocation depth** (stages 5–6): multi-parcel rating (today `selectShipment` quotes the
   first group's warehouse for the whole order), richer consolidation/policy evaluation, human
   approval + AI-assisted ranking behind a decision-policy port.
4. **Customer-facing notifications**: recipients resolve from org owners (needs an
   org-members/user registry) instead of the single `NOTIFY_EMAIL`; SMS via Twilio if wanted.
5. **TikTok Shop re-integration** (removed 2026-12-16): `ProviderKey`/`PROVIDERS` still accept
   `tiktok`, but the connector, OAuth routes and env wiring were deleted. Rebuilding means
   re-adding `integrations/tiktok-shop/v1`, the OAuth routes, and `orderSourceForProvider`.
6. **Dashboard evolution** (`apps/web`): the console exists now (orders/exceptions/warehouses);
   remaining: Better Auth sessions, TanStack Query, per-org user membership.
7. **Hardening**: sweep crashed `processing` pending installs; reconcile stuck `wms_events`
   claims; a DB integration test suite; secret rotation.

Known sharp edges to keep in mind while building: no interactive transactions (Neon HTTP) —
correctness comes from unique constraints + CAS updates; webhook claims that crash before
`markProcessed` block the same `eventId` as duplicates; Shippo webhooks are unsigned by design —
never trust their body, only the re-fetch.
