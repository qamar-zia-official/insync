# Kinetous Fulfillment Platform — Architecture & Walkthrough

Status: matches the working tree as of 2026-12-25 (post TikTok Shop removal; includes the
2026-12-22/23 provider fixes, dark shadcn console, and Shopify webhook registration). For the
teaching-oriented learning path and corrected current behavior, see
[`docs/LEARNING-GUIDE.md`](./LEARNING-GUIDE.md) and its Notion counterpart "Engineering Learning
Path — Fulfillment Platform". For current reference detail see
[`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) and [`docs/FULFILLMENT.md`](./FULFILLMENT.md).

---

## 1. What this system is

An order fulfillment automation platform: a Shopify store's orders flow into the system, get
assigned to warehouses, submitted to a Warehouse Management System (WMS), shipped with real
carrier labels (Shippo), tracked, and reported to operators — with every step persisted, typed,
and auditable.

One paragraph of architecture: the **Hono API** (`apps/api`) receives requests. A route
validates the payload with a Zod schema from **`packages/contracts`**, then calls a **use case**
from **`packages/application/v1`**. Use cases are pure orchestration: they depend only on
**ports** (interfaces) and **domain rules** (`packages/domain`). The concrete implementations of
those ports live in **`packages/db`** (Drizzle/Postgres) and **`packages/integrations`**
(Shopify, mock WMS, Shippo, Mapbox, Resend). Only `apps/api/src/composition.ts` knows the
concrete implementations — it builds every dependency and injects it into every use case. The
**Next.js dashboard** (`apps/web`) talks only to the API, never to the database.

---

## 2. Repository structure

```
fulfillment/
├── AGENTS.md                     # Non-negotiable engineering rules (lifecycle, versioning)
├── ARCHITECTURE.md               # Long-range plan + decisions log (D-13…D-19)
├── CONVENTIONS.md / PLAN.md      # Coding conventions, build order
├── changes.md                    # Append-only change history
├── turbo.json                    # Turborepo pipeline + env passthrough
├── docs/
│   ├── ARCHITECTURE.md           # Current request lifecycle (stage by stage)
│   ├── FULFILLMENT.md            # API surface reference (routes, payloads, env)
│   ├── REPO-MAP.md               # File-by-file developer map
│   ├── LEARNING-GUIDE.md         # Teaching walkthrough, design reasoning, failure modes
│   └── NOTION-FULFILLMENT.md     # Source material for the Notion reference page
│
├── apps/
│   ├── api/                      # Hono HTTP API (Bun runtime, port 4000)
│   │   └── src/
│   │       ├── index.ts          # Entry: loadEnv → createApp → Bun.serve
│   │       ├── env.ts            # Zod-validated environment
│   │       ├── app.ts            # Middleware: request-id → CORS → routes → errors
│   │       ├── composition.ts    # THE wiring point (builds the Container)
│   │       ├── lib/              # auth.ts (bearer), errors.ts (code→HTTP), adapters.ts (clock/logger)
│   │       ├── routes/           # shopify.ts (public OAuth install/callback)
│   │       └── v1/
│   │           ├── router.ts     # Mounts webhooks (public) + operator-guarded routes
│   │           ├── params.ts     # parseBody helper
│   │           └── routes/
│   │               ├── orders.ts         # intake/list/detail/allocate/submit/cancel + exceptions
│   │               ├── organizations.ts  # org + channel reads
│   │               ├── warehouses.ts     # create/list warehouses
│   │               └── webhooks.ts       # shopify | wms | shippo entry points
│   └── web/                      # Next.js 16 operator console
│       ├── app/(console)/        # /orders, /orders/new, /orders/[id], /exceptions, /warehouses
│       ├── features/v1/          # orders | exceptions | warehouses | organizations
│       └── lib/                  # server-only API client, org cookie, formatting
│
├── packages/
│   ├── domain/                   # Types + business rules. Zero workspace deps.
│   ├── contracts/                # Zod wire schemas (v1) — request/response shapes
│   ├── application/              # Ports + use cases (v1) — the business layer
│   ├── db/                       # Drizzle schema + repository adapters (v1)
│   ├── integrations/             # shopify/ | wms/ | shippo/ | mapbox/ | resend/ (each /v1)
│   ├── ui/                       # Shared UI primitives
│   └── eslint-config/ typescript-config/   # Tooling
│
└── packages/db/drizzle/          # Append-only SQL migrations (4 so far)
```

---

## 3. The layered architecture (how it is built)

### Dependency rules (enforced by imports, not tooling)

```
apps/api ──► contracts
    │           ▲
    ├────────► application ──► domain
    │               ▲
    ├────────► db ──┘
    └────────► integrations ──► application (port types) + domain
apps/web ──► contracts (types only) ──► calls apps/api over HTTP
```

- **domain** imports nothing from the workspace.
- **application** imports only `domain`. It never sees HTTP, Zod payload shapes, or SQL.
- **db** and **integrations** implement application ports; provider payloads never escape them.
- **contracts** imports `domain` + zod; it is the only place untrusted HTTP input is validated.
- Everything is **versioned by folder** (`v1` everywhere). New behavior that must not break v1
  gets a `v2` sibling. DB migrations are independent of API versions and additive.

### Who does what

| Layer | Responsibility | Does NOT |
| --- | --- | --- |
| domain | Record shapes, the order state machine, transitions, `AppError`, normalization | runtime validation of input |
| contracts | Zod schemas for every HTTP request/response, params, query strings, webhook acks | talk to external providers |
| application | Use cases (orchestration + decisions) against ports; outcomes as `kind` unions | write SQL, call providers, parse HTTP bodies |
| db | Drizzle repositories implementing ports; constraints carry invariants | know provider vocabulary |
| integrations | Provider adapters; validate untrusted provider payloads with Zod; translate to neutral types | import db |
| apps/api | Validate input, map outcomes to HTTP, assemble the Container | contain business rules |
| apps/web | Render persisted state; mutate via API | touch the DB, compute rules |

---

## 4. Package-by-package

### `packages/domain` (zero dependencies)

| File | Contents |
| --- | --- |
| `order.ts` | `ORDER_STATUSES` + `ORDER_TRANSITIONS` (the lifecycle state machine), `SHIPPING_PREFERENCES` (`cheapest`/`fastest`/`balanced`), money-as-cents records (`OrderRecord`, `OrderItemRecord`, `ShipmentRecord`, `OrderExceptionRecord`), `FulfillmentPlanRecord` (per-warehouse groups), `ShippingRateRecord`, event/exception/WMS-event unions, `ShippingAddressRecord` |
| `warehouse.ts` | `WarehouseRecord` (id, org, name, address, active) |
| `channel.ts` / `channel-record.ts` | `ProviderKey` (`shopify`; `tiktok` retained for re-integration), `ChannelScope` (tenant-safe), `ChannelRecord`, `ChannelCredentials` |
| `organization.ts`, `pending-install.ts`, `webhook.ts` | Tenants, OAuth install intent state machine, webhook claim states |
| `errors/app-error.ts` | `AppError`: stable `code` (11 codes), `retryable`, `context`. Printed form includes code + retryable + sorted `key=value` context + cause chain; `publicMessage` is the generic client-safe text; `toJSON()` for logs |
| `index.ts` | The single export surface (`@repo/domain`) |

### `packages/contracts/src/v1` (Zod)

`envelope.schema.ts` (paging, `ErrorBody`, `WebhookAckSchema`) · `channel.schema.ts`
(organizations/channels) · `order.schema.ts` (the whole order surface incl. `WmsEventPayloadSchema`)
· `warehouse.schema.ts` · `webhook.schema.ts` (`ShippoWebhookPayloadSchema` — permissive by
design). Response schemas are the types the dashboard parses against.

### `packages/application/src/v1`

**Ports** — the seams: `OrderRepository`, `ExceptionRepository`, `WmsEventRepository`,
`WarehouseRepository`, `WarehouseManagementSystem` (`submitOrder`/`cancelOrder`/
`fetchAvailability`), `OrderWebhookConnector`, `DistanceService`, `ShippingProvider`
(`quote`/`purchaseLabel`/`fetchTracking`), `NotificationSender`, `ChannelRepository`,
`PendingInstallRepository`, `WebhookEventRepository`, `Clock`, `Logger`, `IdGenerator`.

**Use cases** (`createX(deps): x(input)` factories; outcomes are `kind` unions; faults throw
`AppError`):

- `ingest-orders` — idempotent create (`org+source+externalOrderId`) → `received` event →
  allocate → submit
- `allocate-order` — WMS stock per SKU + optional distances → single-warehouse and greedy-split
  candidates → select fewest groups then lowest distance → persist plan → `allocated` event
- `submit-order` — CAS `received → submitted`; submits each planned group as its own WMS order
- `cancel-order` — cancel at WMS first, then CAS `→ cancelled`
- `apply-wms-event` — claim `(org, eventId)` → validate transition → CAS status + event →
  shipment upserts → on `packed` triggers carrier selection → notifications
- `select-shipment` — quote Shippo → pick rate by preference (`balanced` = cost + $10/day) →
  purchase label → shipment `label_created` → notify
- `apply-tracking-update` / `apply-tracking-webhook` — shipment lookup by tracking number →
  **re-fetch status from Shippo** (untrusted webhook) → `delivered`/`exception`/`in_transit`
- `apply-order-webhook` — channel lookup → claim `(channelId, deliveryId)` → ingest/cancel/
  uninstall
- `list/get orders`, `list/resolve exceptions`, org/channel/pending-install plumbing
- `errors.ts` — `describeFault(error)` → stable code for logs

**Testing** (`@repo/application/testing`): fakes for every port — `createFakeWms` (scriptable
stock), `createFakeShippingProvider`, `createFakeNotificationSender`, fixed clock, capturing
logger. All use-case tests run in-memory.

### `packages/db`

Tables: `organizations` → `channels` (unique `provider+external_id`) → `channel_credentials`;
`pending_installs` (unique `state`); `webhook_events` (unique `channel_id+delivery_id`);
`orders` (unique `org+source+external_order_id`, `fulfillment_plan` jsonb) → `order_items`,
`order_events` (append-only), `shipments` (unique `order_id`); `order_exceptions`;
`wms_events` (unique `org+event_id`); `warehouses`.

Rules: scope-first (org id required everywhere), rows never leak (`mappers.ts`), **no
interactive transactions** (Neon HTTP) — correctness via unique constraints
(`ON CONFLICT DO NOTHING RETURNING`) and compare-and-set updates
(`UPDATE … WHERE status = ANY(from) RETURNING`). Migrations: `20261130…solid_kronos`,
`20261130…brainy_alice`, `20261211…even_human_robot` (fulfillment tables), `20261215…mixed_bishop`
(warehouses + order columns).

### `packages/integrations` (one folder per provider, each with `config.ts` + `index.ts`)

| Folder | Role |
| --- | --- |
| `shopify/v1` | OAuth support + HMAC-verified order webhook connector (`orders/create|updated|cancelled|delete`, `app/uninstalled`) → neutral `OrderWebhookEvent` |
| `wms/v1` | **Mock WMS** (in-memory accepted orders, seedable stock map, default stock 10, `wms_<orderId>` ids) + HMAC verifier for `POST /v1/webhooks/wms`. The swap point for a real 3PL |
| `shippo/v1` | Real rates/labels/tracking; Zod-validated responses; `429→rate_limited`, `401/403→unauthenticated`, else `dependency_failed` |
| `mapbox/v1` | Geocode + directions-matrix → driving km |
| `resend/v1` | Email sender (single static recipient) + logging no-op sender |

All adapters tested with injected fake `fetch` — no live calls in tests.

### `apps/api`

`composition.ts` builds: DB handle + repositories, mock WMS, optional real adapters (env-gated),
every use case, webhook connectors → the `Container` on the Hono context. `lib/errors.ts` maps
`AppError.code` → HTTP status with a generic client message. `lib/auth.ts` = bearer
`OPERATOR_API_TOKEN` (dev mode authenticates as `dev`). Webhooks/OAuth routes are public and
verify their own signatures.

### `apps/web` (Next.js 16 console)

Static shells + `<Suspense>` + `await connection()` (Cache Components). `features/v1/*` each
with `api/*.server.ts` (one function per endpoint, contract-schema parsing), `actions.ts`
(`'use server'` mutations + `revalidatePath`), client form components. The server-only API
client sends the bearer token; the browser never sees it. Org selection via cookie set by a
server action.

---

## 5. Configuration

| Variable | Required | Effect if missing |
| --- | --- | --- |
| `DATABASE_URL` | yes | API cannot start |
| `SHOPIFY_CLIENT_ID` / `_SECRET` / `SHOPIFY_WEBHOOK_SECRET` | yes | Shopify OAuth/webhooks fail |
| `WMS_WEBHOOK_SECRET` | yes | WMS webhook rejects everything |
| `WMS_WAREHOUSE_ID` | no (default `mock-warehouse`) | Fallback warehouse |
| `OPERATOR_API_TOKEN` | required in production; optional in dev | Dev requests auth as `dev` |
| `SHIPPO_API_TOKEN` | no | No rates/labels; `packed` orders stay without a shipment |
| `MAPBOX_ACCESS_TOKEN` | no | Only single-warehouse allocation (no split plans) |
| `RESEND_API_KEY` + `NOTIFY_EMAIL` | no | Notifications become logged no-ops |
| `WEB_APP_URL` | no | CORS + OAuth redirect target |

Commands: `bunx turbo run typecheck test lint` · `packages/db`: `db:generate`, `db:migrate`,
`db:push` (local only) · `apps/web`: `next build`.

---

## 6. Complete walkthrough: one order's life

**Step 1 — Intake.** Operator opens `/orders/new`, fills the form, presses Create. The server
action calls `POST /v1/orders` → route validates with `IngestOrdersRequestSchema` →
`ingestOrders` verifies the org, inserts the order (`received`) + items + event, runs
`allocateOrder` (queries warehouse rows, mock-WMS stock per SKU, distances if Mapbox configured;
picks the plan: fewest groups then lowest distance), then `submitOrder` CAS-transitions to
`submitted` and registers each group at the WMS. Response shows `created` or `duplicate`
(idempotent re-posts return the existing order).

**Step 2 — Warehouse progress.** The WMS posts signed events to `POST /v1/webhooks/wms`
(`X-WMS-Signature` = hex HMAC of the raw body). Each event: verified → claimed in `wms_events`
(duplicate event ids are acked, never re-applied) → transition validated against
`ORDER_TRANSITIONS` → CAS update → event appended. `accepted → picking → packed`.

**Step 3 — Label purchase.** On `packed`, `selectShipment` quotes Shippo for the first planned
group's warehouse → picks the rate by the order's preference → purchases the label → shipment
saved as `label_created` with carrier/service/tracking → operator notified by email (Resend).
If Shippo is unconfigured or quote/purchase fails, `selectShipment` returns
`shipping_unavailable`/`carrier_failed`, logs, and appends an order event; no exception row is
created today (the `carrier_failed` exception type is defined but unused).

**Step 4 — Shipment.** WMS sends `shipped` (may carry carrier/tracking) → order `shipped`,
shipment `in_transit`. Tracking webhook `POST /v1/webhooks/shippo` (unsigned — the body only
names a tracking number; the status is always re-fetched from the Shippo API) moves things
forward: `DELIVERED` → CAS `shipped → delivered` + shipment `delivered` + email; `FAILURE` →
shipment `exception`; anything else → `in_transit`.

**Step 5 — Operator view.** The console order page shows the whole story at any moment: status
badge, fulfillment plan with per-group WMS ids, shipment panel, and the append-only event
history. Cancellation (any non-terminal state) cancels at the WMS first, then CAS → `cancelled`;
failures open exceptions in `/exceptions`, where the operator resolves/dismisses them.

**Channel path.** Same pipeline, different front door: Shopify HMAC-verified webhooks →
`applyOrderWebhook` (claim by delivery id) → `order_upserted` ingests+submits, `order_cancelled`
cancels, `app/uninstalled` deactivates the channel. Shopify install itself is a durable
OAuth flow (`pending_installs`: create → redirect → claim by state → token exchange → register
webhook topics for `orders/*` and `app/uninstalled` → channel connected → consumed). Source
orders are `api` and `shopify`; `ProviderKey` still lists `tiktok` for future re-integration.

---

## 7. What is not built yet (next up)

1. **Execution driver** — nothing advances orders automatically; the mock WMS never emits
   events. Build a durable background-workflow layer (`packages/tasks`: job records + worker
   loop + retries) and a WMS event driver/simulator so the pipeline runs end-to-end unattended.
2. **Real WMS** — implement `WarehouseManagementSystem` beyond the mock (ShipBob/ShipHero/SP-API
   need a 3PL contract); real inventory model with reservations.
3. **Deeper allocation** — multi-parcel rating (today one quote covers the whole order), richer
   consolidation/policy, human-approval and AI-assisted ranking behind a decision-policy port.
4. **Customer-facing notifications** — recipients from org owners (needs a user registry)
   instead of one static `NOTIFY_EMAIL`.
5. **TikTok Shop re-integration** — removed 2026-12-16; `PROVIDERS` still accepts `tiktok`.
6. **Console hardening** — Better Auth sessions before public exposure; TanStack Query;
   per-org membership.
7. **Operational hygiene** — sweep crashed `processing` installs; reconcile stuck `wms_events`
   claims; DB integration tests; secret rotation.

Sharp edges to respect while building: no interactive transactions (constraints + CAS carry
correctness); a `wms_events` claim that crashes before `markProcessed` blocks that `eventId` as
duplicate; Shippo webhooks are unsigned — only the API re-fetch is trusted. A `failed` claim row
also conflicts on same-id retry, cancellation is allowed from `shipped` by `cancelOrder` even
though `ORDER_TRANSITIONS.shipped` only lists `delivered`, and `ORDER_SOURCES` is
`["api","shopify"]`. The learning guide's §5–§7 record these and the growth paths in detail.
