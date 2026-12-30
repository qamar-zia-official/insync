# Engineering Learning Guide — Order Fulfillment Platform

> **What this is.** A teaching companion to this repository. It uses the actual code as the
> example and the source of truth, so you can learn how to reason about systems: requirements,
> constraints, boundaries, data, workflows, and failure modes.
>
> **What this is not.** A universal recipe. The decisions here were reasonable for this
> project's constraints at this point in time. As you read, ask which constraints would have to
> change before a different decision would be better.

**Verified against:** the working tree on **2026-12-25** (includes the uncommitted work from
2026-12-22/23: provider fixes, dark/shadcn console, and Shopify webhook registration at OAuth
callback). Where this guide and older docs disagree, the code wins; §7 lists the discrepancies
found during verification.

**Notion companion:** "Engineering Learning Path — Fulfillment Platform" (hub:
https://app.notion.com/p/44161a02a8c681bb9c09f29992fa5d0c; child pages 1–6),
nested under the existing "Fulfillment Automation" Notion page. Local path: this file.

---

## 0. How to study this codebase

Read with a repeating five-question lens. Every major section of this guide uses it:

1. **What problem does this part solve?**
2. **What concepts and constraints shaped the design?**
3. **How does the code implement it?**
4. **What tradeoffs and failure cases should I understand?**
5. **How might it change as the system grows, and what lesson transfers?**

Suggested order:

1. Read §1–§2 to build the mental model (purpose, constraints, layers).
2. Read §3 with the code open. Follow one order from HTTP request to database and back, then
   follow a webhook from the provider through to the database and console.
3. Read §4 to turn the walkthrough into design principles.
4. Read §5–§6 to see how the code really behaves under failure and where it will grow next.
5. Do the exercises in §8; trace each answer to a file.

Commands used to verify the repository (run from the repo root):

```bash
bunx turbo run typecheck   # 7 tasks; apps/web is skipped (no typecheck script)
bunx turbo run test --force # 77 tests pass: domain 12, contracts 11,
                            # application 19, integrations 16, api 19
bunx turbo run lint         # 2 tasks: @repo/ui and web only
```

What is **not** covered by automated tests: `packages/db` SQL (no database integration suite),
`apps/web` UI/actions (no test or typecheck script wired into Turbo), and live provider calls.
Keep that in mind: green checks are evidence about part of the system, not all of it.

---

## 1. Purpose and constraints

### 1.1 The business problem

After a customer places an order on a store (for example Shopify), a lot of operational work
happens before the customer receives it: deciding which warehouse can supply each item, sending
the order to a warehouse system, buying a shipping label from a carrier, tracking the parcel,
and keeping an operator informed when something stalls.

This repository is a **modular, typed, versioned order-fulfillment platform** that automates
those steps for stores. Returns are explicitly future scope.

The domain lifecycle (`packages/domain/src/order.ts`) is:

```
received ──► submitted ──► accepted ──► picking ──► packed ──► shipped ──► delivered
    │             │            │           │          │
    └─────────────┴────────────┴───────────┴──────────┴──────► cancelled / failed
```

- `received` — accepted by us, not yet sent to a Warehouse Management System (WMS).
- `submitted` — the WMS accepted the submission and assigned a WMS order id.
- `accepted → picking → packed` — warehouse progress, driven by WMS events.
- `shipped → delivered` — carrier / tracking progress.
- `cancelled`, `failed`, `delivered` — terminal states in the transition table.

### 1.2 What is actually built today

| Capability | Status | Main code |
| --- | --- | --- |
| Order intake API + dashboard form | Built | `apps/api/src/v1/routes/orders.ts`, `apps/web/features/v1/orders` |
| Per-organization warehouses | Built | `packages/db/src/schema/warehouses.ts`, `apps/api/src/v1/routes/warehouses.ts` |
| Allocation engine (single warehouse / greedy nearest split) | Built | `packages/application/src/v1/use-cases/allocate-order.use-case.ts` |
| WMS submission | Built against an in-memory **mock** WMS | `packages/integrations/src/wms/v1/mock-wms.ts` |
| Label purchase (Shippo) | Built (one quote for the whole order) | `packages/application/src/v1/use-cases/select-shipment.use-case.ts`, `packages/integrations/src/shippo/v1` |
| Distances (Mapbox) | Built, optional | `packages/integrations/src/mapbox/v1` |
| WMS webhook progress | Built, HMAC-verified | `packages/integrations/src/wms/v1/webhook.ts`, `apply-wms-event.use-case.ts` |
| Shopify order webhooks + OAuth install | Built | `packages/integrations/src/shopify/v1`, `apps/api/src/routes/shopify.ts` |
| Shippo tracking webhook | Built, unsigned body re-verified by API fetch | `apply-tracking-webhook.use-case.ts`, `apply-tracking-update.use-case.ts` |
| Email notifications | Built (Resend or no-op), single static inbox | `packages/integrations/src/resend/v1` |
| Exception queue + console | Built | `apps/web/features/v1/exceptions`, `apps/api/src/v1/routes/orders.ts` |
| Durable background workflows/retries | **Not built** (work is synchronous today) | desired future `packages/tasks` |
| Real WMS / real inventory reservations | **Not built** (mock in-memory only) | swap point: `WarehouseManagementSystem` port |
| Decision policy: rules engine, human approval, AI ranking | **Not built** | future `FulfillmentPolicy` port |
| Multi-parcel shipping, packages/shipments per group | **Not built** (one shipment row per order) | — |
| User accounts, membership, dashboard auth | **Not built** (single shared operator token) | — |
| Returns | **Not built** (future bounded context) | — |

### 1.3 Constraints that shaped the architecture

Non-negotiable engineering objectives from `AGENTS.md` translate directly into structural
decisions you can see in the code:

| Constraint | Consequence in the code |
| --- | --- |
| Correctness first: no duplicate processing, no invalid state | Unique DB constraints and atomic claims; compare-and-set (CAS) status updates; explicit transition rules. |
| Modularity and clear responsibility | Separate `domain`, `contracts`, `application`, `db`, `integrations`, `api`, `web` packages; ports and adapters. |
| Type safety at boundaries | Zod schemas at HTTP/webhook/provider/env/form boundaries; plain trusted TypeScript inside. |
| Version isolation | Everything versioned by folder (`v1/`); public contracts are versioned separately from API functions and DB migrations. |
| Architectural consistency within a version | One use-case factory shape, one repository shape, one error model, one route pattern. |
| Business configurability | Business rules live in use cases/domain behind interfaces instead of inside routes, SQL, or provider clients. |
| Reliability under untrusted/duplicate/out-of-order events | Webhook verification happens on the raw body; idempotency is enforced by database constraints, not read-then-write checks. |

The important lesson: **these are not abstract principles; each one has a concrete enforcement
point.** When you study a system, for every principle ask "where would this be violated, and
what stops it here?" Sometimes the answer is "nothing yet" — those are the system's known gaps.

---

## 2. The shape of the system

### 2.1 Repository map

```
apps/
  api/            Hono HTTP API: transport, auth, routes, composition root, OAuth/webhooks
  web/            Next.js console: reads/writes the API only (server-side), never the DB
packages/
  domain/         Pure types, constants, state machines, AppError. Zero workspace deps.
  contracts/      v1 Zod request/response/webhook schemas + inferred types.
  application/    v1 ports (interfaces) and use cases (orchestration) + in-memory fakes.
  db/             Drizzle schema, migrations, scope-first v1 repositories.
  integrations/   Provider adapters, each under <provider>/v1:
                  shopify, wms (mock + verifier), shippo, mapbox, resend
  ui/             Shared shadcn/ui primitives and theme tokens.
  eslint-config/  typescript-config/  Tooling.
docs/             Architecture references + THIS learning guide.
```

### 2.2 Dependency direction

The intended import direction is a one-way funnel:

```
                         ┌────────────────────┐
                         │     apps/web       │  Next.js console
                         └─────────┬──────────┘
                                   │ HTTP only (server-side fetch + bearer token)
                         ┌─────────▼──────────┐
                         │     apps/api       │  Hono transport + composition root
                         └──┬───────┬─────────┘
            ┌───────────────┘       └──────────────────┐
            ▼                                          ▼
   packages/contracts                        packages/db (repositories)
   (Zod wire schemas)                                 ▲
            │                                         │ implements ports
            │ imports domain constants/types        │
            ▼                                         │
   packages/application ────────────────► packages/domain (pure)
   (ports + use cases)                          ▲
            ▲                                   │ implements ports
            └──────────── packages/integrations ─┘
                         (Shopify, mock WMS, Shippo, Mapbox, Resend)
```

Rules visible in the imports:

- `domain` imports nothing from the workspace.
- `application` imports only `domain` — never `contracts`, `db`, `integrations`, HTTP, or Zod.
- `db` implements ports defined by `application`; it converts rows to domain records in
  `packages/db/src/repositories/v1/mappers.ts`. Drizzle row types stay inside `db`.
- `integrations` implement ports and translate provider payloads into neutral internal types.
  They never import `db`; credentials/state arrive through injected resolvers.
- Only `apps/api/src/composition.ts` constructs concrete repositories and adapters.
- `apps/web` never imports `db`, `application`, or `integrations`; it imports contracts types
  and calls the API over HTTP.

**Caveat verified in the code:** these dependency rules are enforced by convention and review,
not yet mechanically. `CONVENTIONS.md` §13 describes `no-restricted-imports` lint rules, but the
checked-in `packages/eslint-config/base.js` does not configure them. Only `web` and `ui` have a
lint script; `apps/api` does not. Treat "enforced by lint" in older docs as a planned goal.

### 2.3 The request pipeline (the mental model)

Every HTTP request follows the same pipeline:

```
incoming request
  │
  ├─ request-id middleware (accept valid x-request-id or generate UUID)
  ├─ CORS middleware (allowlist from WEB_APP_URL + localhost in non-production)
  ├─ route matching
  │     ├─ public webhook/OAuth routes → connector verifies signature/state
  │     └─ operator routes → requireOperator (bearer token) → AppError on failure
  ├─ Zod contract schema parses body/query/params (parseBody / safeParse)
  ├─ route maps wire payload + session-derived actor → use-case input
  ├─ use case orchestrates ports; returns a `kind`-tagged outcome or throws AppError
  └─ route maps outcome → HTTP status + JSON envelope
        error → onError → { error: { code, message: publicMessage, requestId } }
```

Why this shape helps: the route never contains business logic, the use case never sees HTTP,
the repository never decides policy, and the integration never leaks provider JSON upward. Each
layer has a small contract with its neighbor, so a change usually stops at one boundary.

---

## 3. Tracing a real order through the code

This section follows one order from creation to delivery. File names are clickable references
in your editor; function names are the anchors.

### 3.1 Intake: `POST /v1/orders`

**Wire contract** — `packages/contracts/src/v1/order.schema.ts`:

- `IngestOrdersRequestSchema` is a `z.strictObject`: unknown fields are rejected.
- Example shape (shortened from `docs/FULFILLMENT.md`):

```json
{
  "organizationId": "00000000-0000-4000-8000-000000000001",
  "source": "api",
  "submitToWms": true,
  "shippingPreference": "balanced",
  "orders": [{
    "externalOrderId": "order-1001",
    "customerName": "Ada Lovelace",
    "customerEmail": "ada@example.com",
    "shippingAddress": {
      "name": "Ada Lovelace", "line1": "1 Analytical Engine Way", "line2": null,
      "city": "London", "region": null, "postalCode": "N1 1AA",
      "countryCode": "GB", "phone": null, "email": null
    },
    "currency": "GBP", "totalAmountCents": 12050,
    "items": [{ "sku": "PUNCH-1", "title": "Punch card", "quantity": 2, "unitPriceCents": 6025 }]
  }]
}
```

**Transport** — `apps/api/src/v1/routes/orders.ts` (`createOrderRoutes`):

1. `router.ts` mounted this route inside a Hono app guarded by `requireOperator`
   (`apps/api/src/lib/auth.ts`). Missing/wrong bearer token throws `AppError("unauthenticated")`
   → 401. In development only, when `OPERATOR_API_TOKEN` is unset, the guard sets actor `dev`.
2. `parseBody(IngestOrdersRequestSchema, await c.req.json())` validates the body. Failure throws
   `AppError("validation_failed")` → 422 (`apps/api/src/lib/errors.ts`).
3. The route calls `container.useCases.ingestOrders({ ...body, actor: "operator" })`.
   The actor comes from the authenticated session side, never from the request body.
4. On `ingested`, it returns HTTP 201 `{ data: { results: [...] } }`; on
   `organization_not_found`, it throws `AppError("not_found")` → 404.

**Use case** — `packages/application/src/v1/use-cases/ingest-orders.use-case.ts`:

```
ingestOrders(input)
  ├─ organizations.findById(input.organizationId)  ── null → { kind: "organization_not_found" }
  └─ for each draft:
       receivedAt = clock.now()
       warehouseId = input.warehouseId ?? draft.warehouseId ?? defaultWarehouseId
       createIfAbsent({ organizationId, source, channelId, externalOrderId,
                        ..., warehouseId, shippingPreference: input.shippingPreference })
         ├─ kind "created" → appendEvent(type "received")
         └─ kind "existing" → reuse existing order (idempotent duplicate)
       if input.submitToWms:
         allocateOrder({ organizationId, orderId, actor })
           ├─ "allocated" → submitOrder(...) → record submission result
           ├─ "allocation_failed" reason "no_active_warehouses"
           │      → submitOrder(...)  // fallback to default/specified warehouse
           ├─ "allocation_failed" (e.g. "insufficient_stock")
           │      → exceptions.create(type "allocation_failed"); submission failed
           └─ anything else → submission failed
       results.push({ kind: created ? "created" : "duplicate", order, submission })
```

Things worth noticing:

- **Idempotency is in the database, not a pre-check.** The repository does
  `INSERT ... ON CONFLICT (organization_id, source, external_order_id) DO NOTHING RETURNING *`
  (`packages/db/src/repositories/v1/order.repository.ts`, `createIfAbsent`). If the insert
  returns no row, the method selects the existing order and returns `kind: "existing"`. Two
  concurrent identical requests cannot both create an order; the loser gets the existing row.
  The contract is `(organizationId, source, externalOrderId)`.
- **Duplicate semantics (verified):** with `submitToWms: true`, `allocateOrder` runs even for an
  existing order. If it is already past `received`, `allocateOrder` returns `invalid_status`,
  which `ingestOrders` maps to `submission: { kind: "failed", message:
  "allocation:invalid_status" }`; the order is unchanged. The `"skipped"` submission exists in
  `submitNow` only for the edge state where the order is still `received` but already has a
  `wmsOrderId`. An existing order still `received` can be allocated and submitted again; an
  identical webhook delivery is stopped earlier by the webhook claim as `duplicate`.
- **Order creation is not one transaction.** The Neon HTTP driver used here has no interactive
  transactions. `createIfAbsent` inserts the order row, then inserts items, then returns. A
  crash between the two leaves an order with no items (documented in
  `packages/db/ARCHITECTURE.md`). This is a deliberate tradeoff, not an oversight; a future
  recovery/transaction strategy is listed as follow-up.
- **Order-created events are appended separately.** A crash after the order insert but before
  `appendEvent` leaves an order without its `received` audit row. Again: partial-failure
  handling is a documented sharp edge.

`ingestOrders` delegates allocation and submission to other use cases injected as functions
(interfaces), not by importing their internals:

```ts
export interface IngestOrdersDeps {
  readonly organizations: OrganizationRepository;
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly warehouses: WarehouseRepository;
  readonly wms: WarehouseManagementSystem;
  readonly distances: DistanceService | null;
  readonly allocateOrder: AllocateOrder;
  readonly submitOrder: SubmitOrder;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly defaultWarehouseId: string;
}
```

This is dependency injection by factory: `createIngestOrders(deps)` closes over ports. In tests,
`packages/application/src/testing/fakes.ts` provides in-memory fakes for every port; the route
similarly builds a fake container. No database or network is needed to test business logic.

### 3.2 Allocation: choosing warehouses

**Code:** `packages/application/src/v1/use-cases/allocate-order.use-case.ts`.

The use case requires the order to be `received`. Then:

1. `warehouses.list(orgId)` and keep only `active` warehouses. If there are none, return
   `{ kind: "allocation_failed", reason: "no_active_warehouses" }` (the ingest flow treats this
   as "use the fallback warehouse"; `POST /v1/orders/:orderId/allocate` maps it to 409 conflict).
2. For each warehouse, call `wms.fetchAvailability({ warehouseId, skus })`. A provider error is
   caught, logged, and treated as "nothing available here" (empty availability) — the order
   shouldn't fail just because one warehouse lookup failed.
3. If a `DistanceService` is configured (Mapbox token present), compute driving distance from
   each warehouse address to the order's shipping address. Errors become `distanceKm: null`.
4. Build **candidates**:
   - **Single-warehouse candidates:** every warehouse whose available units cover every item
     quantity (`canFulfillCompletely`). Each becomes a one-group plan.
   - **Greedy split candidate (only when distances exist):** sort warehouses nearest-first,
     iterate remaining item quantities and take as much as each warehouse has. If all units are
     covered, produce one group per contributing warehouse. If not, no split candidate.
5. Pick the winner: **fewest groups first, then lowest total distance** (missing distance sorts
   last, treated as infinity). If no candidate exists → `allocation_failed: "insufficient_stock"`.
6. Persist with `orders.savePlan`, append an `allocated` order event, log, return
   `{ kind: "allocated", order, groups }`.

Example of the ranking on `orders.use-cases.test.ts`:

- one warehouse can supply all SKUs at distance 50 km → 1 group beats any 2-group split;
- no single warehouse has both SKUs; Near has SKU-A, Far has SKU-B (distances 5 km / 20 km) →
  greedy split groups `[Near(SKU-A), Far(SKU-B)]`, both submitted separately.

What the code teaches:

- **The allocation function produces candidates and ranks them by explicit rules.** It is not
  mixed with shipping purchase or WMS submission. That separation makes it easy to later add a
  policy layer that evaluates cost/time/margin on the same candidate list.
- **Distances are optional.** Without Mapbox, the system still allocates if one warehouse can
  fulfill the whole order; it does not pretend to rank splits without data.
- **Stock availability is advisory, not reserved.** The WMS is asked "how much do you have?"
  and later "please fulfill"; nothing locks units between those calls. A real WMS with
  reservations or a transaction would be needed to prevent overselling under concurrency.
- **The mock WMS** (`packages/integrations/src/wms/v1/mock-wms.ts`) returns `defaultStock` (10)
  unless seeded with an `initialStock` map. That is a development convenience, not an inventory
  model.

**Subtle behavior worth knowing (verified):** both the top-level intake body and each
`CreateOrderRequest` accept a `shippingPreference` field, but the route/use case only read the
top-level `input.shippingPreference` for all orders; the per-order field is accepted by the
schema and then ignored. The dashboard form sends the top-level field. This is the kind of
thing only reading the code (not the schema alone) reveals.

### 3.3 Submission to the WMS

**Code:** `packages/application/src/v1/use-cases/submit-order.use-case.ts`.

Behavior for an order that is `received` and has no `wmsOrderId`:

- If the order has a non-empty `fulfillmentPlan`, iterate each group:
  - build a subset of the order containing only that group's items/quantities;
  - call `wms.submitOrder({ order: subset, warehouseId: group.warehouseId })`;
  - if the WMS throws → create a `wms_failed` exception and return `{ kind: "wms_failed" }`
    (order remains `received`, so it can be retried);
  - if the WMS returns `{ kind: "rejected", reason }` → transition `received → failed`, append
    a `failed` event, create a `wms_rejected` exception, return `wms_rejected`;
  - otherwise collect the group's `wmsOrderId`.
  - After all groups succeed: CAS transition `received → submitted` with the first group's
    `wmsOrderId` as the order's `wmsOrderId`; then save the plan again with per-group WMS ids;
    append a `submitted` event.
- If there is no plan, submit the whole order once with `input.warehouseId ?? order.warehouseId
  ?? defaultWarehouseId` (the default warehouse fallback when no warehouses are configured).
- On a lost CAS (another writer changed the status first), re-read the order: if it is no
  longer `received`, return `already_submitted`; otherwise `invalid_status`.

**Mock WMS behavior:** `submitOrder` checks `config.rejectWarehouseId`, then rejects unknown? No
— it stores orders in a `Map<string, string>` keyed by **order id**, deriving `wms_<orderId>`.
That means all groups of one order receive the same WMS id in the mock (documented known
limitation, cosmetic for the mock). A real WMS adapter would issue distinct ids per submission.

**Why CAS matters here:** two concurrent submit requests both read `received`. Both call the WMS
before the transition. The first `UPDATE ... WHERE status IN ('received')` wins; the second
updates 0 rows. The loser returns `already_submitted` (or `invalid_status`) rather than
double-transitioning. Note the WMS side effect can still happen twice in that race — idempotent
keys belong on downstream submissions in a production system.

### 3.4 Where the data lives

Schema files live in `packages/db/src/schema/`. The fulfillment tables:

```
organizations ──1:N── channels ──1:N── webhook_events (unique channel_id+delivery_id)
      │                  │
      │                  └──1:1── channel_credentials
      ├──1:N── pending_installs (unique state)
      ├──1:N── warehouses
      ├──1:N── order_exceptions (org-scoped; order_id nullable)
      ├──1:N── wms_events (unique organization_id+event_id)
      └──1:N── orders (unique organization_id+source+external_order_id)
                  ├──1:N── order_items
                  ├──1:N── order_events (append-only)
                  └──1:1── shipments (unique order_id)
```

Migration history in `packages/db/drizzle/`:

1. `20261130071931_solid_kronos` — organizations, channels, credentials, legacy inventory tables
   (seeded from the old `shopify_session` table).
2. `20261130125550_brainy_alice` — pending installs.
3. `20261211094506_even_human_robot` — order fulfillment tables; drops inventory tables.
4. `20261215052444_mixed_bishop` — warehouses + `orders.shipping_preference` and
   `orders.fulfillment_plan` (additive).

Repository rules (`packages/db/ARCHITECTURE.md`):

- **Scope first.** Order/exception/warehouse methods take the owning `organizationId`; there is
  no bare-order-id read/write that can cross tenants. Channel methods take a `ChannelScope`
  (`organizationId + provider + externalId`) and resolve to the internal channel id.
- **Rows never leak.** `mappers.ts` converts Drizzle rows into `@repo/domain` records, dates
  included (`Date` → ISO string). Provider vocabulary never appears in table/column names.
- **Constraints carry invariants.** Unique indexes make concurrent writes safe; there are no
  interactive transactions because the Neon HTTP driver lacks them. Correctness relies on:
  - atomic single statements (`INSERT ... ON CONFLICT DO NOTHING RETURNING`);
  - compare-and-set status updates (`UPDATE ... WHERE status = ANY(from) ... RETURNING`);
  - ordered follow-up writes that are safe to repeat (e.g., upserts).
- **`transition` preserves lifecycle timestamps.** The first time a state is reached, its
  timestamp (`submittedAt`, etc.) is set; later transitions do not overwrite it.

### 3.5 Webhook-driven progress: WMS events

**Route:** `POST /v1/webhooks/wms` in `apps/api/src/v1/routes/webhooks.ts` (mounted publicly in
`v1/router.ts`, never behind `requireOperator`).

```
raw request body (string)
  │
  ├─ container.wmsWebhooks.verify({ rawBody, headers: { "x-wms-signature" } })
  │    HMAC-SHA256 hex(rawBody, WMS_WEBHOOK_SECRET) compared timing-safe
  │    then JSON parse + WmsEventPayloadSchema (discriminated union by `type`)
  │    failure → AppError("unauthenticated") → 401
  ├─ container.useCases.applyWmsEvent({ ...payload, traceId: requestId })
  └─ map outcome: applied → ack "processed"
                  duplicate → ack "duplicate"
                  anything else → ack "ignored" (HTTP 200)
```

**Use case:** `packages/application/src/v1/use-cases/apply-wms-event.use-case.ts`:

1. Find the order by `(organizationId, orderId)`; missing → `not_found`.
2. `wmsEvents.claim({ organizationId, orderId, eventId, eventType, receivedAt })` inserts into
   `wms_events` with `ON CONFLICT DO NOTHING RETURNING`. A conflict → `duplicate` (no work).
3. Translate the WMS event type to the target order status with
   `orderStatusForWmsEvent` (`accepted → accepted`, `picking → picking`, `packed → packed`,
   `shipped → shipped`, `delivered → delivered`, `cancelled → cancelled`, `failed → failed`).
4. Validate against `ORDER_TRANSITIONS` via `canTransitionOrder(order.status, nextStatus)`.
   Invalid transition → mark the claim failed (`"invalid_transition"`), create an
   `invalid_transition` exception with `eventId/from/to`, return `invalid_transition`
   (route acknowledges `ignored` so the WMS does not retry forever).
5. Otherwise, in a try block:
   - CAS `orders.transition({ from: [order.status], to: nextStatus, at: occurredAt, ... })`;
     `null` means a concurrent writer changed status → throw (recorded as failed claim, error
     propagates);
   - append an `order_events` row with `type = input.type`, `fromStatus`, `toStatus`, `message =
     reason`, `actor = "wms"`;
   - for `shipped`: upsert a shipment row (`in_transit`, carrier/service/tracking fields,
     shippedAt = occurredAt); for `delivered`: upsert shipment (`delivered`, deliveredAt);
   - for `packed`: call `selectShipment` with the order's `shippingPreference ?? "balanced"`,
     and log a warning if it does not create or skip a shipment;
   - for `shipped`/`delivered`: if notifications are configured, send an email (failures are
     caught and logged, never block state);
   - mark the claim `processed`.
6. On error: mark the claim `failed` with the fault code, log, rethrow.

**Key ideas this demonstrates:**

- **Idempotency is a durable claim, not a memory flag.** The unique constraint on
  `(organization_id, event_id)` is the guarantee.
- **State transitions are conditional writes.** `transition` updates only when the row is still
  in one of the expected `from` statuses. A stale/out-of-order event loses cleanly.
- **Failure evidence is persisted.** Exceptions and order events are rows an operator can see,
  not just log lines.

**Verified sharp edges (important for reasoning):**

- The claim table has no retry path: any existing `(organization_id, event_id)` row returns
  `duplicate` even if its status is `failed` (the repository does not inspect existing status).
  A failed event retried with the same id is acknowledged as duplicate instead of re-processed.
  The "claim outcomes" concept in root `ARCHITECTURE.md` (`claimed | already_processed | retry`)
  is not implemented as such in `wms-event.repository.ts`. Fixing this needs a retry/reclaim
  policy and is part of the planned durable-workflow work.
- A crash after claiming but before `markProcessed` leaves the row `processing`, blocking the
  same event id forever; operators must reconcile.
- `invalid_transition` exceptions are inserted on each new event id that violates the
  transition table; there is no partial unique index on open exceptions.
- The WMS route maps `not_found` and `invalid_transition` to HTTP 200 `ignored` — intentional
  acknowledgement, not a successful state change.

### 3.6 Label purchase on `packed`

**Code:** `packages/application/src/v1/use-cases/select-shipment.use-case.ts`.

Triggered from `applyWmsEvent` after the order transitions to `packed` (or callable directly
by the app; there is no public HTTP route for it). Flow:

1. Find order; if it is already `packed`/`picking` and a shipment with a `trackingNumber`
   exists, return `{ kind: "skipped", reason: "already_purchased" }` — the idempotency guard.
2. Require status `packed` or `picking`, and resolve the warehouse: the first group's warehouse
   in `fulfillmentPlan`, otherwise `order.warehouseId`. Missing warehouse → skipped.
3. If no `ShippingProvider` is configured (`shipping: null` from composition) → return
   `shipping_unavailable` and log a warning.
4. `shipping.quote({ origin: warehouse.address, destination: order.shippingAddress })`.
   - Quote throws → append an `order_events` row with `type: order.status` (e.g. `packed`),
     from/to = current status, message `"Shipping quote failed: <code>"`, actor `"shipping"`,
     log error, return `{ kind: "carrier_failed", error }`.
5. Empty rates → `carrier_failed: "no_rates"`.
6. Select a rate from `SHIPPING_PREFERENCES`:
   - `cheapest`: lowest amount, tie-break fewest days;
   - `fastest`: fewest days, tie-break lowest amount;
   - `balanced`: lowest `amountCents + estimatedDays * weightPerDayCents`
     (`preferenceWeightPerDayCents` is wired as 1000 cents, i.e. $10/day in `composition.ts`).
7. `shipping.purchaseLabel({ rateId, carrier, service })`; upsert shipment `label_created`
   with tracking details; log; if notifications configured, email the operator
   (`order.notify.failed` logged if sending fails); return `shipment_created`.
8. If purchase throws: append an order event with `"Label purchase failed: <code>"`, log error,
   return `{ kind: "carrier_failed", error }`. **It never throws and never creates an
   exception row.**

**Correction to older docs:** `docs/ARCHITECTURE.md` and the Notion summary previously said
that a `carrier_failed` exception is recorded here. In the current code it is not:
`select-shipment.use-case.ts` has no `ExceptionRepository` dependency; it records an order
event and returns `carrier_failed`, and `applyWmsEvent` only logs a warning. The domain constant
`carrier_failed` and `wms_event_invalid` exist in `EXCEPTION_TYPES` and the console styles, but
no code currently inserts those exception types. This is both a documentation correction and a
good example of **vocabulary existing ahead of the workflow that will use it**.

**Tradeoffs / gaps visible here:** the quote is for the whole order from the first plan group's
warehouse (multi-group orders are not priced per parcel yet); the shipment table is 1:1 with
orders, so "number of groups" ≠ "number of shipments" is only respected conceptually, not yet
modeled; Shippo JSON is validated with Zod and errors translated in
`packages/integrations/src/shippo/v1`; provider details never reach the domain.

### 3.7 Shippo tracking webhook: trust by re-fetch

**Route:** `POST /v1/webhooks/shippo` (`webhooks.ts`).

1. Parse JSON and `ShippoWebhookPayloadSchema` (a permissive `z.object(...).passthrough()` that
   only extracts a tracking number from `data.tracking_number` or top-level `tracking_number`).
2. If no tracking number → ack `{ status: "ignored", deliveryId: "unknown" }`.
3. Call `applyTrackingWebhook({ trackingNumber, traceId })`.

**Use cases:** `apply-tracking-webhook.use-case.ts` (find shipment by tracking number) →
`apply-tracking-update.use-case.ts`:

- Look up `orders.findShipmentByTracking(trackingNumber)`; if missing → `not_found`.
- No shipping provider configured → `shipping_unavailable`; shipment has no carrier →
  `unchanged`; shipment already delivered → `unchanged`.
- Load the order; re-fetch authoritative tracking state from the provider:
  `shipping.fetchTracking({ carrier, trackingNumber })` → `"in_transit" | "delivered" |
  "exception"`.
- If `"delivered"` and order is `shipped`: CAS `shipped → delivered`, append a `delivered` order
  event (`actor: "carrier"`), upsert shipment `delivered`, notify if configured; otherwise
  return `unchanged` with a reason.
- If `"in_transit"`/`"exception"` and shipment status actually changes: upsert shipment status
  (preserving existing carrier/tracking fields), log, return updated.
- Same status already → `unchanged: "no_status_change"`.

Then the route maps `applied` or `unchanged` → ack `processed`; anything else → `ignored`. The
HTTP ack is always 200 for an accepted tracking notification.

**Why this design matters:** Shippo does not sign tracking webhooks. The payload is treated as
an untrusted hint ("check this tracking number"), and the only source allowed to change state is
the provider API response. That inverts the usual rule ("verify signature") into a stronger
pattern when signatures are impossible: **never let untrusted input set state directly**.

**Tradeoffs:** each webhook triggers an API call; there is no webhook claim table for Shippo
(idempotency comes from state comparisons and CAS); a malicious caller who knows a tracking
number can trigger re-fetches; status mapping collapses anything not `DELIVERED`/`FAILURE` to
`in_transit`.

### 3.8 Channel path: Shopify OAuth and order webhooks

**OAuth install flow** (`apps/api/src/routes/shopify.ts` + `packages/application/src/v1/use-cases/*pending-install*`):

```
GET /shopify/install?shop=demo.myshopify.com&org=<uuid>     (public)
  ├─ assertShopDomain(shop)                                 → 422 if invalid
  ├─ createPendingInstall(org, provider shopify, externalId shop, random 64-hex state,
  │    scopes SHOPIFY_DEFAULT_SCOPES, redirectUri = current origin + /shopify/callback)
  │    • revokes any older pending installs for the same org+provider+shop
  │    • creates row with status "pending", expiresAt = now + 10 min
  └─ redirect 302 to https://<shop>/admin/oauth/authorize?client_id&scope&redirect_uri&state

GET /shopify/callback?code&shop&state&timestamp&host&hmac   (public)
  ├─ verifyCallbackHmac(query, SHOPIFY_CLIENT_SECRET):
  │    remove hmac/signature, sort keys, URL-encode, replaceAll("+", "%20"), HMAC-SHA256 hex,
  │    timing-safe compare
  ├─ assert shop, require state + code
  ├─ claimPendingInstall(provider shopify, state, externalId shop, callbackHost, timestamp)
  │    atomic UPDATE ... SET status='processing', claimedAt, callbackHost, ...
  │    WHERE state=? AND provider='shopify' AND external_id=? AND status='pending'
  │      AND expires_at > now
  │    no row → AppError("unauthenticated") (401)
  ├─ POST https://<shop>/admin/oauth/access_token (client_id, client_secret, code)
  │    parse { access_token, scope? } with Zod
  ├─ registerShopifyWebhooks({ shopDomain, accessToken, baseUrl = SHOPIFY_WEBHOOK_BASE_URL
  │    ?? WEB_APP_URL })  ← must be configured, otherwise AppError("unsupported")
  │    for each topic in orders/create, orders/updated, orders/cancelled, orders/delete,
  │    app/uninstalled: POST /admin/api/2026-10/webhooks.json with address
  │    <baseUrl>/v1/webhooks/shopify; HTTP 422 containing "already been taken" counts as already
  │    registered
  ├─ connectChannel({ organizationId: claimed.install.organizationId, provider shopify,
  │    externalId shop, credentials }) → upsert channel (active) + save credentials
  ├─ completePendingInstall(processing → consumed, channelId)
  └─ redirect to WEB_APP_URL/?installed=<shop> (or "/")
  on any error → failPendingInstall(best-effort) + rethrow
```

`pending_installs` is the durable proof that an install intent existed: the callback's owning
organization comes from the claimed row, never from the query string. The state is one-shot
(`pending → processing → consumed`), concurrent callbacks cannot both claim it, and failures
are recorded with a reason (`dependency_failed`, etc.).

Current limitations visible in the code: `/shopify/install` is public (any caller who knows an
organization UUID can start an install; the pending row records intent but authenticates no
user); the token exchange does not use the injected `ShopifyOAuthConnector` (the connector is
constructed in `composition.ts` but unused by routes); there is no timeout wrapper around the
token exchange fetch; crashed `processing` rows are not swept; `SHOPIFY_WEBHOOK_TOPICS` is
imported unused in `routes/shopify.ts` (the registration module defaults to its own constant).

**Shopify order webhooks** (`POST /v1/webhooks/shopify`):

```
raw body + headers (x-shopify-hmac-sha256, -topic, -shop-domain, -webhook-id, -event-id)
  ├─ connector.verify:
  │    require hmac, topic, shop, deliveryId(webhook id)
  │    HMAC-SHA256 base64(raw body, SHOPIFY_WEBHOOK_SECRET), timing-safe compare
  │    VerifiedOrderWebhook { provider: "shopify", externalId: normalized shop,
  │                            deliveryId, eventId, topic }
  ├─ connector.parse:
  │    orders/create|updated  → OrderPayloadSchema → order_upserted (neutral OrderWebhookOrder)
  │    orders/cancelled       → OrderPayloadSchema → order_cancelled (reason cancel_reason)
  │    orders/delete          → OrderDeletePayloadSchema → order_cancelled
  │    app/uninstalled        → channel_uninstalled
  │    other topics           → ignored
  └─ applyOrderWebhook:
       channels.findByProviderExternalId(provider, externalId) → null → unknown_channel (route 404)
       webhookEvents.claim({ scope, deliveryId, eventId, topic, receivedAt })
         unique (channel_id, delivery_id) via ON CONFLICT DO NOTHING
         conflict → duplicate (no work)
       switch event.kind:
         order_upserted   → ingestOrders({ org from channel, source:
                            orderSourceForProvider(provider), channelId: channel.id,
                            submitToWms: true, warehouseId: event.order.warehouseId,
                            shippingPreference: null, orders: [event.order],
                            actor: "provider:webhook" })
         order_cancelled  → orders.findByExternalId(org, source, externalOrderId)
                            missing → create exception "unknown_order", mark claim processed,
                                      return unknown_order (route acks processed)
                            found   → cancelOrder(...)
         channel_uninstalled → channels.markUninstalled(scope, now)
         ignored          → no-op
       markProcessed(claim, now) → outcome applied or ignored
       on error → markFailed(claim, errorCode, now) + rethrow
```

Notice:

- The source for all providers is currently `orderSourceForProvider(provider)` which returns
  `"shopify"`; `OrderSource` is `["api", "shopify"]` (TikTok removed from sources on
  2026-12-16), while `ProviderKey` still lists `tiktok` for future re-integration. Prefer fixing
  that function when adding a real second provider; it is a visible simplification.
- The webhook claim is a **delivery-level** idempotency key; the order insert is a separate
  **business-level** idempotency key (`org+source+externalOrderId`). A retried delivery hits the
  webhook claim; a *different* delivery for the same order hits the order constraint and returns
  a duplicate result.
- `applyOrderWebhook` ignores the result of `ingestOrders`/`cancelOrder` beyond the
  organization-not-found throw: even if WMS submission failed (recorded in the ingest result
  and an exception), the webhook is marked processed and acknowledged. Acceptance ≠ fulfillment.
- Same claim-retry issue as WMS: a `failed` webhook claim still conflicts on retry with the same
  delivery id and is acknowledged as duplicate. `markFailed` increments `attempts`, but nothing
  reads it yet.

### 3.9 The operator console path

**Code:** `apps/web/`.

- `app/(console)/layout.tsx` prerenders a static header shell; the dynamic sections sit behind
  `<Suspense>` and call `await connection()` from `next/server` (Next.js 16 Cache Components
  frozen/static/dynamic rules — see `apps/web/ARCHITECTURE.md`). This lets pages partially
  prerender while runtime data streams in.
- Each page's async section resolves the current organization via
  `lib/organization.ts` (`fulfillment_console_org` cookie validated against the org list,
  otherwise first org). **The cookie is a UI convenience, not an authorization boundary** — the
  API enforces tenancy on every request.
- `features/v1/orders/api/orders.server.ts` (and analogous files) are `server-only` functions,
  one per API endpoint, calling `lib/api-client.ts`. The client sends the server-held
  `OPERATOR_API_TOKEN` as a bearer token (never exposed to the browser), uses `cache:
  "no-store"`, and parses every response through the `@repo/contracts` response schema. A schema
  mismatch is shown as an error, never silently accepted.
- Mutations are server actions (`features/v1/*/actions.ts`): parse `FormData` with the contract
  request schema, call the server API client, `revalidatePath` affected routes, return
  `ActionState` (idle/success/error). Server actions are treated as untrusted entry points; the
  API re-validates and authorizes everything.
- Client components (`useActionState`) render pending spinners and error/success text from the
  action state. UI state always renders persisted API data (no optimistic "shipped").
- Styling uses `@repo/ui` (shadcn/ui, `radix-rhea` preset, dark-only root class). Status badge
  maps are `Record<OrderStatus, string>` and exception type maps are
  `Record<OrderException["type"], string>`, so adding a domain status/type becomes a compile
  error in the UI until styled — exhaustiveness as a design tool.

Current gaps: the console has no login of its own (network placement + shared operator token
only); `apps/web/package.json` has no `typecheck` or `test` script, so Turbo typecheck/test skip
it; read paths fetch per request (no client cache layer like TanStack Query yet).

---

## 4. Major design choices, reasoning, and tradeoffs

Each choice below is presented with the five-question lens. This is where the transferable
systems-engineering lessons live.

### D1. Layered packages with one composition root

- **Problem:** An order touches HTTP, validation, business rules, SQL, and third-party APIs. If
  each route does all of it, logic is duplicated, tests need a database/network, and changing a
  provider or contract ripples everywhere.
- **Concepts/constraints:** dependency inversion, single responsibility, testability, version
  isolation, "a route should not contain the fulfillment algorithm."
- **Implementation:** domain (pure rules) ← application (use cases + ports) ← adapters (db,
  integrations); API routes translate transport to use cases; `apps/api/src/composition.ts`
  constructs every concrete adapter and use case once. `contracts` is the wire boundary.
- **Tradeoffs/failure cases:** more files and indirection for small changes; mappers must be
  maintained; dependency boundaries currently rely on conventions/review (no lint rule
  enforcement); composition is manual and must be updated for each new use case (easy to forget
  in tests because test containers hand-build partial containers).
- **How it changes with growth:** extract repeated wiring, enforce import rules in lint/CI, add
  task package as another composition root; keep composition roots the only provider-aware
  places.
- **Transferable lesson:** Structure code by **rate of change and trust level**, not by technical
  type alone. Put untrusted-input translation at the edge, stable business rules in the middle,
  volatile external services behind interfaces. One wiring point makes dependencies visible and
  testable.

### D2. Contracts at the boundary, inferred types, strict requests

- **Problem:** HTTP payloads are untrusted and external; TypeScript types vanish at runtime.
  Hand-written duplicated types drift from validation.
- **Concepts/constraints:** parse, don't validate; single source of truth for shape; consumers
  must be protected from breaking changes; provider payloads are not public contracts.
- **Implementation:** `packages/contracts/src/v1/*.schema.ts` define Zod schemas with
  `z.strictObject` for requests (unknown keys rejected), tolerant `z.object` for responses,
  and export `z.infer` types. Routes use `parseBody`/`safeParse`; responses from adapters are
  validated with provider schemas inside `integrations` (e.g. Shippo rate/label/tracking
  schemas) and translated into domain/application types. `apps/web` parses API responses with
  the same response schemas. Money is integer minor units (`...Cents`); timestamps are ISO
  strings on the wire and domain records.
- **Tradeoffs/failure cases:** schemas are not yet used to validate provider webhooks that
  bypass HTTP contracts? (Shopify has its own provider schema; WMS verifier uses contract
  `WmsEventPayloadSchema` inside the integration — a slight layering wrinkle worth noting.)
  Webhook translation can produce values (e.g., empty address strings) that the HTTP intake
  contract would reject, because the webhook path doesn't run `IngestOrdersRequestSchema`
  (it calls the use case directly with the neutral shape). Validation at one boundary does not
  automatically protect another boundary. There are no frozen contract fixtures yet even
  though `ARCHITECTURE.md` describes compatibility fixtures; current tests verify present
  behavior only.
- **How it changes with growth:** freeze fixtures per version and add golden contract tests;
  add a v2 sibling folder for any incompatible request/response change; keep old v1 routes and
  schemas working; use generated clients if the number of endpoints grows.
- **Lesson:** A boundary is a **contract + validation + translation**. Zod schemas infer types
  so validation and types cannot drift; versions isolate consumers from evolution. Check every
  entry point separately — an API contract does not magically guard a webhook path.

### D3. Domain model as pure rules and explicit state machines

- **Problem:** Lifecycle rules (what status may follow another, what an event means) get buried
  in SQL updates, `if` chains, and UI code, causing invalid states and inconsistent behavior.
- **Concepts/constraints:** domain purity (no I/O/Zod/DB), explicit constants, exhaustiveness,
  auditability, money as integer cents.
- **Implementation:** `packages/domain/src/order.ts` exports
  `ORDER_STATUSES`, `ORDER_TRANSITIONS`, `canTransitionOrder`, `assertOrderTransition`,
  `orderStatusForWmsEvent`, `WMS_EVENT_ORDER_STATUS`, `isTerminalOrderStatus`,
  `orderStatusForCancellation`, plus records (`OrderRecord`, `FulfillmentPlanRecord`,
  `ShipmentRecord`, `OrderExceptionRecord`, …). Status unions drive `Record<Status, …>` in UI
  and state mapping; `switch` statements end with `assertNever`.
  `packages/domain/src/webhook.ts` similarly defines webhook claim statuses + transitions
  (note: the current webhook repository marks processed/failed directly rather than using
  these transition helpers; another "vocabulary ahead of enforcement" spot).
- **Tradeoffs/failure cases (verified):**
  - The transition table is not the only gate. `cancelOrder` permits `cancelled` from any
    non-terminal status by passing `from: [order.status]` to the repository; that includes
    `shipped`, even though `ORDER_TRANSITIONS.shipped` lists only `delivered`. The repository's
    CAS enforces whatever `from` array the caller provides, not the domain table. The UI also
    shows Cancel for `shipped`. So the effective state machine is "domain table where
    enforced + caller-provided from-sets elsewhere." This is a classic invariant-ownership bug
    risk: if the rule matters, enforce it in one place (repository reads transition table,
    or use case always calls `canTransitionOrder`).
  - `ORDER_EVENT_TYPES` includes `exception_opened`/`exception_resolved`, but no code appends
    those event types yet; failures are recorded as separate exception rows and order events
    only for status transitions (plus shipping failure events typed as the current status).
  - `AppError` lives in domain (pure, no deps) and is used everywhere; that is pragmatic, though
    some purists keep error taxonomies in application.
- **Lesson:** Make state machines data, use exhaustive unions, and **decide explicitly where
  enforcement lives**. A rule written in domain but not consulted by a writer is documentation,
  not enforcement.

### D4. Ports and adapters; provider isolation; fakes

- **Problem:** External services (Shopify, WMS, Shippo, Mapbox, Resend) have unstable payloads,
  timeouts, credentials, and error shapes. Business logic shouldn't depend on them.
- **Concepts/constraints:** hexagonal/ports-and-adapters; interface segregation; boundary
  validation; error translation; test doubles.
- **Implementation:**
  - Ports in `packages/application/src/v1/ports/*.port.ts`: repositories, `Clock`,
    `IdGenerator`, `Logger`, `NotificationSender`, `DistanceService`, `ShippingProvider`,
    `WarehouseManagementSystem`, `OrderWebhookConnector`, etc. Each port has explicit typed
    input/output; outcomes use `kind` unions; faults throw `AppError`.
  - Adapters:
    - `packages/db`: Drizzle repositories (scope-first, mappers).
    - `integrations/shopify/v1`: webhook connector (HMAC, provider schema, translate) and
      OAuth/graphql/webhook-registration helpers.
    - `integrations/wms/v1`: mock WMS implementing `WarehouseManagementSystem`, plus HMAC
      verifier for WMS events (uses contract payload schema).
    - `integrations/shippo/v1`: HTTP client with timeout/AbortController, Zod-validated
      responses, error translation (`429 → rate_limited`, `401/403 → unauthenticated`, other
      non-2xx → `dependency_failed` with truncated provider message), parcel constants,
      carrier-token derivation.
    - `integrations/mapbox/v1`: geocoding + driving distance in km, with `country` param to
      avoid geocoding ambiguity.
    - `integrations/resend/v1`: email sender + noop sender logging.
  - Tests: each adapter tested with injected fake `fetch` and fixtures/JSON responses; use
    cases tested with in-memory fakes in `packages/application/src/testing/fakes.ts`; route
    tests use Hono `app.request()` and fakes. No live provider calls in tests.
- **Tradeoffs/failure cases:** provider adapters can drift from real APIs (two real bug fixes
  in `changes.md` 2026-12-22: Mapbox `country`, Shippo `mass_unit` and tracking schema are
  examples of why contract tests against recorded fixtures matter); the Shippo adapter has
  hard-coded parcel defaults and a carrier-token map that must stay in sync; errors from
  provider APIs are collapsed in places; optional adapters are `null` in composition and
  behavior changes (no splits without Mapbox, no labels without Shippo, no-op emails without
  Resend).
- **How it changes with growth:** add a new provider by implementing the same port in
  `integrations/<provider>/v1` (new internal contract → `v2` sibling of provider folder);
  swap mock WMS for real WMS without touching use cases; add an AI/ranking policy behind a new
  port later.
- **Lesson:** Define the interface the **business needs**, then translate each provider into it
  at the edge. Keep provider payloads behind the adapter; validate provider responses because
  they are untrusted input too.

### D5. Idempotency and concurrency without interactive transactions

- **Problem:** Webhooks retry, clients retry, two requests can race. Duplicate processing or
  double transitions corrupt orders. The chosen Postgres driver (Neon HTTP) has no interactive
  transactions.
- **Concepts/constraints:** at-least-once delivery, uniqueness constraints, atomic claims,
  compare-and-set, eventual recovery; distinguish "accepted" from "completed."
- **Implementation (the actual idempotency map):**

| What | Key / mechanism | Where |
| --- | --- | --- |
| Orders | unique `(organization_id, source, external_order_id)` + `ON CONFLICT DO NOTHING RETURNING` | `orders_org_source_external_key`; `order.repository.ts#createIfAbsent` |
| Shopify/provider webhooks | unique `(channel_id, delivery_id)` claim row; `duplicate` on conflict | `webhook_events`; `webhook-event.repository.ts#claim` |
| WMS webhooks | unique `(organization_id, event_id)` claim row; `duplicate` on conflict | `wms_events`; `wms-event.repository.ts#claim` |
| Order status transitions | CAS: `UPDATE ... SET status=to WHERE org=? AND id=? AND status IN (from)` | `order.repository.ts#transition` |
| Shipments | unique `order_id`; upsert preserves prior non-null carrier/tracking fields | `shipments`; `order.repository.ts#upsertShipment` |
| Label purchase | skip if shipment already has `trackingNumber` | `select-shipment.use-case.ts` |
| OAuth installs | unique `state`; one-shot claim `pending → processing` where unexpired | `pending_installs`; `pending-install.repository.ts#claim` |
| Tracking status | CAS `shipped → delivered`; state comparison for shipment status | `apply-tracking-update.use-case.ts` |

- **Tradeoffs/failure cases:**
  - Partial writes without transactions (order row vs items vs events) and claim rows that
    stick in `processing`/`failed`. Failed claims currently block same-id retries (see §3.5).
  - No full transactional outbox; follow-up writes (event append, shipment upsert, plan save)
    can be skipped by a crash while the status already changed. For example `submitGroups`
    transitions first, then saves per-group WMS ids and appends the event; a crash between
    leaves a submitted order missing ids/event. Re-checking consistency/reconciliation is a
    real operational need.
  - CAS protects status but not every side effect: WMS `submitOrder` can be called twice before
    the transition; stock is not reserved during allocation; availability + allocation are not
    atomic with WMS fulfillment. Real systems add idempotency keys to downstream calls and
    reservations/locks at the source of truth.
  - The mock WMS deduplicates by order id, masking per-group uniqueness needs.
- **How it changes with growth:** durable workflow/job table or queue with retry and
  reconciliation; per-provider submission idempotency keys; inventory reservations; proper
  Postgres transactions with `SELECT ... FOR UPDATE` if using a driver that supports them;
  outbox table for guaranteed event publication; claim reclaim/lease with expiry (and treat
  failed claims as retryable).
- **Lesson:** Put idempotency where the concurrency actually happens (the database), and write
  down every key's scope. If you cannot use transactions, make every step safe to repeat and
  plan reconciliation for the gaps. A unique constraint is a stronger guarantee than a
  read-then-write check.

### D6. Errors: outcomes for business results, faults as exceptions

- **Problem:** Callers conflated "not found/already done/invalid state" with crashes and
  returned inconsistent HTTP responses and leaky messages.
- **Concepts/constraints:** two channels; expected outcomes are values, unexpected/fault errors
  are exceptions; stable codes; safe client messages; diagnosable logs without leaking secrets
  or PII.
- **Implementation:**
  - Use cases return `kind`-tagged unions (`not_found`, `invalid_status`, `already_submitted`,
    `wms_rejected`, `allocation_failed`, `carrier_failed`, …).
  - Faults throw `AppError` (`packages/domain/src/errors/app-error.ts`) with stable code
    (`validation_failed`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `unsupported`,
    `rate_limited`, `dependency_failed`, `dependency_timeout`, `uncertain_outcome`, `internal`),
    `retryable` flag derived from code, `context` for logs, optional `cause`.
    `message` includes `code=... retryable=... sorted context` plus cause chain for logs;
    `publicMessage` is fixed per code and is what API responses use.
  - HTTP mapping in `apps/api/src/lib/errors.ts`: validation_failed 422, unauthenticated 401,
    forbidden 403, not_found 404, conflict 409, unsupported 501, rate_limited 429,
    dependency_failed 502, dependency_timeout 504, uncertain_outcome 503, internal 500.
    Envelope `{ error: { code, message: publicMessage, requestId } }`.
  - `onError` logs `request.failed` with requestId, code, method, path, retryable, and safe
    context; provider errors are translated inside adapters (e.g. Shippo status → code); no
    secrets/PII are logged. Route handlers map use-case outcome kinds to statuses (e.g.
    `wms_rejected` → 409 conflict, `wms_failed` → 502).
- **Tradeoffs/failure cases:** `CONVENTIONS.md` error table says `unsupported` should be 422,
  code maps to 501; `validation_failed` table says 400 (422 for webhooks), code maps 422
  everywhere — docs drifted; trust code. Some use cases log outcome details twice or map domain
  outcomes to different HTTP codes inconsistently (`already_submitted`/`already_cancelled` are
  200; `not_found` vs wrong-org is deliberately indistinguishable 404). `AppError` message
  includes context, so it must never be shown to clients — the code enforces that only
  `publicMessage` enters envelopes. `describeFault` returns only the code for structured logs.
- **Lesson:** Design an explicit error taxonomy at the start: what is a normal result a caller
  should branch on, what is a fault, what is retryable, what is safe to show a user. Keep the
  detailed diagnostic representation separate from the public representation.

### D7. Tenancy, authentication, authorization, and webhook trust

- **Problem:** Multiple organizations share the system; provider webhooks are public HTTP
  endpoints; the dashboard and operators need access without exposing secrets; webhook payloads
  must not be trusted as identity.
- **Concepts/constraints:** tenant isolation at the data layer; separate identity mechanisms per
  caller type (operator bearer token vs webhook HMAC vs OAuth state/HMAC); "scope-first"
  repository APIs; least-information responses; secrets never logged.
- **Implementation:**
  - Every business row is organization-owned (or joins to one); order/exception/warehouse
    repositories require `organizationId`; `ChannelScope` combines org + provider + external id.
    Cross-tenant access returns `not_found`, not `forbidden`.
  - Operator routes use `requireOperator` with `Authorization: Bearer $OPERATOR_API_TOKEN`;
    tokens compared timing-safe; production fails closed at startup if the token is missing;
    development without a token authenticates as `dev` (explicit dev convenience).
  - Webhooks use HMAC over the **raw body**: Shopify base64 HMAC-SHA256; WMS hex HMAC-SHA256;
    both use custom timing-safe comparison. Verification happens before parsing/applying.
  - Shippo webhook is unsigned by provider design → body is only a lookup hint; provider API
    re-fetch is the trusted source (see §3.7).
  - Shopify OAuth callback verifies Shopify's query HMAC and claims a durable, expiring,
    one-shot pending install state; organization comes from the claimed row.
  - Env secrets live in `apps/api/src/env.ts` Zod schema; `.env` is gitignored; `.env.example`
    holds placeholders.
- **Tradeoffs/failure cases:** operator token is a shared static secret (no user identity,
  roles, revocation, or per-org membership); console has no login; `/shopify/install` is public
  and can initiate an install for an arbitrary known org; `shopifyOAuth` connector unused;
  Shippo re-fetch allows anyone with a tracking number to trigger lookups; timing-safe string
  compare is hand-written (constant time for equal lengths; returns early on length mismatch);
  `requireOperator` treats missing token in development as `dev` which is unsafe if production
  flag is misconfigured (production startup check mitigates).
- **How it changes with growth:** Better Auth sessions + membership/roles (CONVENTIONS/PLAN
  describe this as a future phase), scope derived from membership rather than a request param;
  authenticated dashboard-initiated installs; per-provider signing secrets rotation; rate
  limiting public endpoints.
- **Lesson:** Separate the ways you prove who is calling (authn) from what they may do (authz)
  and from data scoping (tenancy); never let a webhook payload declare its own tenant trust.
  Put scoping in repository signatures so forgetting it is hard, and make absence of a
  credential fail closed in production.

### D8. Evidence and state: three separate statuses and an append-only event log

- **Problem:** "The webhook was accepted", "the order moved to packed", and "the carrier
  delivered the parcel" are different facts. Conflating them causes false UI claims and lost
  audit history.
- **Implementation:** Order status (`orders.status`), shipment status (`shipments.status`), and
  webhook/WMS claim status (`webhook_events.status`, `wms_events.status`) are separate columns;
  `order_events` is append-only with actor/message/timestamps; exceptions are a separate
  operational queue with resolution metadata; provider calls that fail append evidence rows and
  log.
- **Tradeoffs:** event types are sometimes overloaded (shipping failures append an event whose
  `type` is the current order status); exception vocabulary has unused values; no
  `exception_opened` event emitted; `order_events` append isn't in the same transaction as the
  transition, so a crash can leave state without its history row.
- **Lesson:** Model distinct facts separately and make audit records append-only. When you add
  asynchronous work, add explicit workflow/job state; don't infer work state from memory or
  logs. UI should only display what persisted evidence supports.

### D9. Dashboard architecture: server-rendered, server-side secrets, honest states

- **Problem:** The API requires a bearer operator token; browsers must not see it. The console
  must show persisted state, handle loading/errors/empty states, and survive contract drift.
- **Concepts/constraints:** Next.js 16 App Router with Cache Components (`cacheComponents:
  true`), Suspense + `connection()` for request-time data, server components and server actions,
  shared contract schemas, no direct DB access from web.
- **Implementation:** as in §3.9. `lib/api-client.ts` is `server-only`, attaches token, sends
  `cache: "no-store"`, parses responses with contract schemas, converts non-2xx into `ApiError`
  carrying `{code, status, requestId}`; forms use `useActionState` with `ActionState` union;
  `revalidatePath` refreshes after mutations; organization picker is a cookie + server action;
  shadcn components from `@repo/ui`.
- **Tradeoffs:** no login/session; server-side fetch per request (no TanStack Query cache yet);
  tests absent for web; token must be available in the web server environment; cookie org
  selection is convenience only; error messages display API `publicMessage` plus code/request id.
- **Lesson:** Keep secrets on the server; treat the API as the single authority; make the UI
  render only persisted truth and make loading/empty/error states first-class. When auth
  arrives, the feature call sites can stay the same while `lib/api-client.ts` changes.

### D10. Configuration, optional capabilities, and composition

- **Problem:** The same code runs locally, in tests, and in production, with optional providers
  and environment-specific settings. Misconfiguration should fail understandably.
- **Implementation:** `apps/api/src/env.ts` validates known env vars with Zod once at startup
  (`loadEnv()`), requiring `DATABASE_URL`, Shopify OAuth/webhook secrets, `WMS_WEBHOOK_SECRET`;
  defaults `API_PORT=3000`, `WMS_WAREHOUSE_ID=mock-warehouse`, `SHOPIFY_APP_HOST=localhost:${API_PORT}`;
  production requires `OPERATOR_API_TOKEN` (>=16 chars). `composition.ts` builds capabilities
  conditionally: Shippo only with `SHIPPO_API_TOKEN`; Mapbox only with `MAPBOX_ACCESS_TOKEN`;
  Resend only with `RESEND_API_KEY` + `NOTIFY_EMAIL`, otherwise a logging no-op sender.
  `turbo.json` declares passed-through env names for Turbo's strict env mode.
- **Tradeoffs:** unknown env vars are stripped by Zod (so `.env.example` extras like Better Auth
  variables are ignored by the API today); `API_PORT` default 3000 conflicts with docs/example
  4000; optional capability absence silently changes behavior (no split allocation without
  Mapbox; no labels without Shippo; no emails without Resend) — visible in logs and outcomes,
  but easy to miss in dev; no feature flag/config table beyond env; provider wiring is manual.
- **Lesson:** Validate configuration at startup, make optional dependencies explicit in
  composition, and design failure/default behavior per capability. Documentation of env vars is
  code-adjacent and drifts easily — treat `.env.example`, `env.ts`, `turbo.json`, and docs as
  one thing to keep in sync (a config schema package would help).

---

## 5. Verified code vs docs vs aspirations (as of 2026-12-25)

Older docs and `changes.md` are valuable history but not always current. Here are discrepancies
verified by reading the code and running tests; the architecture docs were corrected in this
same documentation pass where noted.

| Claim / expectation | Actual behavior in the working tree | Where it matters |
| --- | --- | --- |
| `docs/ARCHITECTURE.md`: order sources are `api`, `shopify`, `tiktok` | `ORDER_SOURCES = ["api", "shopify"]`; `ProviderKey` still includes `tiktok`; `orderSourceForProvider` always returns `"shopify"` | Contracts (`OrderSourceSchema`), Shopify-only channel ingestion |
| Older docs: `packed` + failed/missing Shippo records a `carrier_failed` exception | No `carrier_failed` exception is ever created. `selectShipment` appends an order event and returns `carrier_failed`; `applyWmsEvent` logs a warning and marks the claim processed; shipment stays absent; order remains `packed` | Operator sees only the order event if they open the order; exception queue does not show it |
| `docs/FULFILLMENT.md`: exception types list omitted `allocation_failed` and `carrier_failed`; implied all types are used | `EXCEPTION_TYPES` has 8 values; created today: `wms_rejected`, `wms_failed`, `allocation_failed`, `invalid_transition`, `cancellation_failed`, `unknown_order`. Never inserted: `carrier_failed`, `wms_event_invalid` | Domain/UI vocabulary is ahead of creation sites |
| Event types imply exception lifecycle events | `exception_opened` / `exception_resolved` exist in `ORDER_EVENT_TYPES` but are never appended | `order_events` currently records status transitions + shipping failures only |
| Claims are retryable after failure ("claimed / already_processed / retry" in root ARCHITECTURE §6.1) | `wms_events` / `webhook_events` claims return `duplicate` for any existing `(scope,eventId/deliveryId)` regardless of status; a failed claim blocks the same id | Retry semantics; need `retry` handling or new event id |
| `CONVENTIONS.md` says unsupported → 422 and validation_failed → 400/422 | Code maps `unsupported` → 501 and `validation_failed` → 422 everywhere | API consumers |
| `docs/NOTION-FULFILLMENT.md` / Notion page: status 2026-12-16; port 4000; carrier_failed exception | Working tree has 2026-12-22/23 changes + webhook registration; API_PORT code default 3000 (`.env.example` sets 4000); no carrier_failed exception | Reference docs corrected in this pass |
| `docs/REPO-MAP.md` Shopify files list omits webhook registration | `webhook-registration.ts` exists and is called from `/shopify/callback`; `SHOPIFY_WEBHOOK_BASE_URL` env added | Docs updated |
| `shopifyOAuth` connector is wired in composition | Constructed but never called by routes (routes exchange token directly) | Dead/unused connector in current flow |
| `packages/integrations` exports `./tiktok-shop/v1` | No `src/tiktok-shop` directory; stale export target | Package consumers importing it would fail |
| `SHOPIFY_WEBHOOK_TOPICS` imported in `routes/shopify.ts` | Imported but unused (registration module uses its own constant default) | Unused import |
| Validation at HTTP boundary protects all order writes | Webhook translation bypasses `IngestOrdersRequestSchema` and can yield empty strings from missing Shopify address fields; no DB CHECKs on those fields | Data quality edge for webhook orders |
| Order state machine enforced everywhere | `cancelOrder` allows `shipped → cancelled` by passing `from: [order.status]`; `ORDER_TRANSITIONS.shipped` only allows `delivered`; repository CAS enforces caller `from` array | Consistency bug risk for cancellation rules |
| Every package checked by turbo typecheck/test/lint | `apps/web` lacks `typecheck`/`test` scripts; `apps/api` lacks `lint`; `db` lacks test script; `packages/ui` lacks test script. Typecheck runs 7 tasks; lint runs 2; tests 5 packages / 77 tests | CI coverage blind spots |
| `.env.example` / `turbo.json` reflect env | `.env.example` contains Better Auth vars, `OPERATOR_EMAILS`, `TIKTOK_*`, Trigger/3PL/Cloudinary/Google vars not read by `env.ts`; `turbo.json` has leftover/duplicate names (`RESEND_API_KEY` twice, `THREE_PL_API_KEY`, etc.) | Config confusion; Zod strips unknowns |
| Root README describes earlier phases/inventory routes | Historical; not the current code | Use `docs/` + this guide for current behavior |
| Dependency rules enforced by lint | Not configured in `eslint-config/base.js`; `CONVENTIONS §13` is aspirational | Architecture enforcement relies on review |

Also verified current details useful for studying: `API_PORT` default 3000 in `env.ts`; the test
suite has 77 passing tests (forced run); no `packages/tasks` exists; order ingest runs
synchronously in the HTTP request; `docs/ARCHITECTURE.md` previously claimed allocation/
dashboard were not implemented (stale; corrected in this pass).

---

## 6. Failure modes: what happens, and what to consider

| Failure scenario | Current behavior | Why it matters / possible improvement |
| --- | --- | --- |
| Duplicate `POST /v1/orders` for same org/source/external id | `createIfAbsent` conflict returns existing order; response `kind: duplicate`; no second row/items. If still `received` and `submitToWms`, submission can run again | Database uniqueness works. Side effects (WMS submit) are not keyed by an idempotency token; concurrent duplicates could double-submit before status transition. |
| Two concurrent allocations for the same stock | Both can see available units and both allocate (availability is advisory; no reservation) | Real WMS needs reservations/atomic decrement; this is the mock/in-memory limitation. |
| Crash after order row insert before items/event | Order without items / without `received` event | Neon HTTP has no interactive transactions; recovery/reconciliation needed. |
| WMS submission rejected (`rejected`) | Order `received → failed`, event `failed`, exception `wms_rejected` | Clear evidence; external WMS state and local state should be reconciled if uncertain. |
| WMS submission throws/timeout | Exception `wms_failed`, order remains `received`, outcome `wms_failed` (route 502); retry possible | Distinguishes "unknown/provider failure" from "explicit rejection." But repeated throws create duplicate exceptions (no dedupe). |
| WMS event duplicate `eventId` | Claim conflict → outcome `duplicate`, ack duplicate, no work | Correct for processed events. |
| WMS event fails mid-apply or invalid transition | Claim `failed`; invalid transition also opens `invalid_transition` exception; event ack `ignored` (200) | Retry with same event id is treated as duplicate — no automatic retry; reconcile/re-drive with new event id or fix claim logic. |
| WMS event arrives out of order (e.g., `packed` before `accepted`) | `canTransitionOrder` false → exception `invalid_transition`, claim failed, ack ignored, order unchanged | Out-of-order updates are rejected safely but there's no queue/reordering; the earlier state may now be stuck. |
| Crash while WMS claim is `processing` | Row stays `processing`; same eventId future deliveries are duplicates | Needs lease/expiry reclaim; documented sharp edge. |
| WMS `packed` but Shippo not configured / quote or purchase fails | `selectShipment` returns `carrier_failed` or `shipping_unavailable`; appends order event for exceptions on quote/label (actor shipping) or logs warning; claim still processed; order remains `packed`; no shipment row; no exception row | Operator must check order events/logs; adding an exception row and retry path would surface it in the queue. Also single quote covers whole order from first group's warehouse. |
| Shopify webhook unknown shop/channel | `applyOrderWebhook` returns `unknown_channel`; route throws 404 not_found | No webhook claim row exists to record the attempt; no operator queue entry. |
| Shopify cancellation for unknown order | Creates `unknown_order` exception, marks claim processed, acks processed | Good example of recording an expected anomaly instead of failing retries forever. |
| Shopify `orders/updated` for existing order | `ingestOrders` returns duplicate; does not update items/address/amount | `order_upserted` name suggests upsert but existing orders are not modified; teaching point: verify update semantics before relying on a name. |
| Shopify delivery claim fails after claim insert | `markFailed` records error + increments attempts; retry same delivery id is duplicate; no retry processor | Needs delivery retry/replay tooling and dead-letter view. |
| Shopify install callback replay or wrong shop | Claim requires state+provider+externalId pending+unexpired; replay/wrong → 401; install records stay `pending`/failed | Good state/expiry guard; public install initiation and no auth remain. |
| Shippo tracking webhook forged/unknown tracking | Only tracking number read; unknown → not_found → ack ignored; known → provider re-fetch; `DELIVERED` only applies when order is `shipped` | Trust inversion works; no signature means lookup-only trust and possible API-call amplification. |
| Delivery carrier reports delivered but order state already changed/terminal | `applyTrackingUpdate` returns unchanged for not shipped; no state corruption | CAS + state check protects. |
| Notification send fails | Resend error caught in use cases and logged; order/shipment state still committed | Good separation of critical state from best-effort side effect; operator may miss email. |
| Dashboard API contract mismatch | `lib/api-client.ts` throws `ApiError("internal", ... "did not match its contract")`; page renders error alert | Prevents silent UI corruption; releases must keep schemas/tests in sync. |
| API misconfigured in production (no operator token) | `loadEnv()` throws at startup and process does not start | Fail closed. Optional provider missing silently disables feature (label/split/email), visible through logs/outcomes; be deliberate when operating. |

---

## 7. If the system grows: how decisions likely change

This is reasoning about evolution, not a critique of today's implementation. Current scope is a
single process, mock WMS, synchronous pipeline; larger scale changes which constraints dominate.

1. **Durable background workflows (AGENTS stage 3).** Today ingest calls allocation/submission
   inline; a process crash mid-request can leave partial work, and HTTP latency includes WMS
   calls. Growth: an outbox/job table (`packages/tasks`), worker loop, explicit workflow state,
   retries with backoff, idempotency keys; `accepted webhook` returns quickly; state stays in
   the DB. This also fixes failed-claim retries and stuck claims (leases/reconciliation).
2. **Real WMS and inventory reservations.** Replace `createMockWms()` with a real adapter
   implementing `WarehouseManagementSystem` (same port). Allocation must become
   transactional/reservation-aware; the question "can this warehouse fulfill?" needs stock
   held or reserved atomically. With a driver supporting transactions, lock rows
   (`FOR UPDATE`) in deterministic order; otherwise use reservation rows with unique keys and
   compensation. Provider contracts for 3PLs become explicit adapters (new provider folder/
   version, not domain changes).
3. **Multi-parcel shipping and shipment/package modeling.** Split the 1:1 `shipments` table
   into groups/packages/shipments with explicit relationships, quote and purchase per group,
   store label/package data, reconcile uncertain purchase outcomes (`uncertain_outcome` code is
   already in `AppError` vocabulary). The domain already returns `FulfillmentGroup[]` to allow
   this additively.
4. **Policy, approval, AI ranking (stages 6–7).** Introduce a `FulfillmentPolicy` port after
   policy input candidates exist; rules first, human approval for exceptional spend, AI ranking
   last behind a port that can only rank hard-constraint-feasible candidates. Persist decision
   candidates/rationale/actor in a decisions table; workflow waits in DB state for approval.
   Domain remains the enforcer of hard constraints.
5. **Identity and tenancy.** Move from shared `OPERATOR_API_TOKEN` to Better Auth sessions and
   organization membership/roles; derive scope from session/membership rather than request
   parameters; protect OAuth install initiation; add rate limiting for webhooks. The
   repository scope-first pattern makes this change feasible without reshaping data.
6. **Contract compatibility.** Before external consumers depend on v1, add frozen fixtures in
   `__fixtures__/v1` and golden serialization tests; any breaking request/response behavior goes
   into `v2/` sibling folders across contracts/application/api/web; DB migrations remain
   independent (expand → migrate → contract). Add `no-restricted-imports` lint to enforce
   dependency rules mechanically and a root verification script.
7. **Observability and testing.** Add DB integration tests against real Postgres (the
   `SKIP_DB_INTEGRATION` convention exists in docs but no test files), web tests/typecheck
   wired into Turbo, API lint, structured log correlation/trace propagation into tasks,
   dead-letter/exception views, metric/alerting for stuck claims.
8. **Returns (stage 10 future).** Separate bounded context importing fulfillment read ports;
   fulfillment never imports returns. Keep concepts in existing packages free of return
   concepts until designed.

Notice the pattern: growth usually adds **new adapters, new workflow state, or new versions**,
rather than rewriting the core rules. That is the payoff of the boundaries chosen here.

---

## 8. Transferable lessons, exercises, and study path

### 8.1 Lessons that transfer (not a universal recipe)

1. **Start from invariants and failure modes, not frameworks.** Which writes must never
   duplicate? Which states must never skip? Which inputs are untrusted? Those answers determine
   whether you need a DB unique key, a CAS update, HMAC verification, or a re-fetch.
2. **Put each invariant where it can actually be enforced.** Database constraints for
   uniqueness/concurrency; domain functions for pure rules; use cases for orchestration;
   repository signatures for tenancy; boundary schemas for untrusted input. A rule in a doc or
   an unused constant is not enforcement.
3. **Separate the acceptance of work from completion of work.** Webhook ack means "received";
   persisted order/shipment/claim state is the truth. This shapes UI honesty and retry design.
4. **Boundaries are contracts + validation + translation.** Translate provider/wire formats at
   the edge into neutral types; keep internal vocabularies stable; version public shapes by
   folder, and freeze fixtures when consumers depend on them.
5. **Make side effects idempotent by explicit key.** Write down the scope of every key. Prefer
   atomic claims and CAS over read-then-write. Where transactions are unavailable, make every
   step repeatable and plan reconciliation.
6. **Two error channels.** Expected outcomes are return values; faults are exceptions with
   stable codes, retryability, safe public message, and separate diagnostic context.
7. **Trust boundaries are per entry point.** Operator API, provider webhooks, OAuth callbacks,
   and Shippo tracking each have different verification; do not assume one boundary's check
   protects another path (see webhook translation bypassing HTTP contract constraints).
8. **Model evidence explicitly.** Append-only events, exceptions with resolution metadata, and
   separate status fields make debugging, auditing, and honest UI possible.
9. **Keep infrastructure out of the business core; inject it from one composition root.**
   Tests become fast fakes; swapping providers becomes an adapter change; optional capabilities
   are explicit.
10. **Documentation drifts; code and tests are the source of truth.** Periodically reconcile
    docs and types against behavior (this pass found stale claims). Prefer comments/types that
    the compiler can check and tests that assert guarantees.

### 8.2 Exercises (trace the answer in code)

1. Trace `POST /v1/orders` with `submitToWms: false`. Which rows are created? What does the
   response `submission` field contain? What order status results? (Start at route → use case.)
2. What happens if two identical Shopify `orders/updated` webhooks with the same
   `X-Shopify-Webhook-Id` arrive at the same time? What if two *different* delivery ids carry
   the same order id? Find both uniqueness constraints.
3. Remove `wms_events` unique index mentally: which concurrency bug returns? Why doesn't the
   in-memory claim check in fakes prove the real guarantee?
4. A WMS sends `packed`, then crashes before marking processed? Which row is stuck and what
   happens on retry with the same event id? What change would make retries work?
5. List every place order status changes. Which ones call `canTransitionOrder`, and which rely
   on passing a `from` array to the repository? What invariant risk does that create?
6. Walk a `shipped` order through the dashboard's Cancel button: what does the UI allow, what
   does `cancelOrder` do, and what does `ORDER_TRANSITIONS` say? Propose the single place to
   enforce the rule.
7. Where can provider payloads enter the system without passing through `@repo/contracts`
   request schemas? Pick two such paths and identify the validation done at that boundary
   instead.
8. What would a `carrier_failed` exception need? Find where a label purchase failure currently
   leaves evidence and what code change would surface it in `/exceptions`.
9. Why is the Shippo webhook body treated as a hint and not as state? What would you change if
   Shippo someday signs webhooks?
10. Suppose you add a `priority` field to warehouses to break ties in allocation. Which files
    and versions change? Could this be additive in v1? What about changing an existing
    required response field?

### 8.3 Study path through the files (in order)

1. **Purpose/constraints:** `AGENTS.md` (sections 1–5, 11), `docs/LEARNING-GUIDE.md` §1, then
   `packages/domain/src/order.ts` + `packages/domain/src/order.test.ts` — smallest pure model.
2. **Wire contract:** `packages/contracts/src/v1/order.schema.ts`,
   `packages/contracts/src/v1/contracts.test.ts`, `packages/contracts/src/v1/envelope.schema.ts`.
3. **Business orchestration:** `packages/application/src/v1/ports/*.port.ts`,
   `ingest-orders`, `allocate-order`, `submit-order`, then `orders.use-cases.test.ts` and
   `packages/application/src/testing/fakes.ts` (see how fakes mirror port contracts).
4. **Persistence:** `packages/db/src/schema/orders.ts`, `packages/db/drizzle/*/migration.sql`,
   `packages/db/src/repositories/v1/order.repository.ts`, `mappers.ts`,
   `packages/db/ARCHITECTURE.md`.
5. **HTTP edge and composition:** `apps/api/src/http-app.ts`, `v1/router.ts`, `lib/auth.ts`,
   `lib/errors.ts`, `v1/routes/orders.ts`, `env.ts`, `composition.ts`, and the API route tests.
6. **Integrations and webhook trust:** `packages/integrations/src/wms/v1`,
   `apply-wms-event.use-case.ts`, `select-shipment.use-case.ts`, `shippo/v1`,
   `apply-tracking-update.use-case.ts`, `apply-tracking-webhook.use-case.ts`, `mapbox/v1`,
   `resend/v1`, then `shopify/v1/webhook.connector.ts`, `apply-order-webhook.use-case.ts`,
   `pending-install` use cases and `apps/api/src/routes/shopify.ts`.
7. **Console:** `apps/web/ARCHITECTURE.md`, `lib/api-client.ts`, `lib/organization.ts`,
   `features/v1/orders/actions.ts`, `features/v1/orders/api/orders.server.ts`,
   `app/(console)/orders/[orderId]/page.tsx`, `features/v1/exceptions`.
8. **Reference corrections & history:** `docs/ARCHITECTURE.md`, `docs/FULFILLMENT.md`,
   `docs/REPO-MAP.md`, `changes.md` (read as history, verify against code), and the Notion
   "Engineering Learning Path — Fulfillment Platform" pages.

### 8.4 What you should understand now

After working through this guide and the files above, you should be able to explain:

- Why the repository is split into domain, contracts, application, db, integrations, api, and web,
  and how a request flows through them without skipping boundaries.
- How an order gets created idempotently, allocated by quantity-aware rules, submitted, advanced
  by WMS events, labeled via Shippo, tracked via provider re-fetch, and reconciled through
  exceptions.
- How the system guarantees correctness without interactive transactions (unique constraints,
  atomic claims, CAS) and where those guarantees currently stop (retries, partial writes,
  reservations).
- Why webhook authenticity, input validation, tenancy scoping, and idempotency are different
  concerns with different mechanisms.
- How errors are split into business outcomes and faults, and how logs vs API responses get
  different views.
- How the dashboard reads truth from the API without holding secrets in the browser, and why
  versions are isolated by folders and contracts.
- Which parts are real today vs vocabulary/aspirations, and what concrete changes would take
  the system to durable workflows, real WMS, multi-parcel shipping, and authenticated tenancy.

### 8.5 Glossary

- **Port / adapter:** interface owned by application (port) and implementation in an outer layer
  (adapter). Ports keep business logic independent of technology/providers.
- **Use case:** one orchestration function/factory implementing a business action (`createX(deps)
  → x(input)`); returns outcome unions; throws `AppError` for faults.
- **Repository:** adapter that reads/writes persistent data behind a port, converts rows to
  domain records.
- **Contract:** public wire schema (Zod here) + inferred type at a system boundary; requests
  strict, responses tolerant; versioned by folder.
- **Composition root:** the one place concrete implementations are constructed and injected
  (`apps/api/src/composition.ts`).
- **Idempotency:** property that repeating an operation has the same effect as doing it once;
  here enforced by unique keys/claims and CAS.
- **CAS (compare-and-set):** conditional update that succeeds only if current state matches the
  expected state; used for safe concurrent transitions.
- **HMAC:** keyed hash used to verify a message came from someone holding the shared secret;
  must be computed over the exact raw bytes and compared timing-safely.
- **Outcome vs fault:** expected business result returned as a tagged value vs unexpected/
  invalid operation thrown as `AppError`.
- **Discriminated union:** object union tagged by a literal field (here `kind`/`type`) enabling
  exhaustive narrowing; `assertNever` makes missing cases compile errors.
- **Dependency injection:** supplying dependencies (ports) through a factory/parameters rather
  than importing concrete implementations inside business code.
- **Partial prerendering / Cache Components (Next 16):** static shell prerendered, dynamic data
  streamed in via Suspense + `connection()`.
- **Shim terms in docs:** "stage" = AGENTS.md lifecycle stage; "port" vs "connector" = same
  interface/adapter idea; "vN" = version folder sibling.

---

## 9. Verification & documentation change log (for this pass)

- Inspected all source files in `apps/api`, `apps/web`, `packages/*` (excluding generated UI
  primitives), all root/package docs, `changes.md`, `docs/*`, and the Notion
  "Fulfillment Automation" page.
- Ran `bunx turbo run typecheck` (7 tasks, all green, cached), `bunx turbo run test --force`
  (77 tests, 0 failures), and `bunx turbo run lint` (2 tasks, green, cached). Did not run
  `next build` or database migrations; no live provider calls.
- Added this learning guide; updated `docs/ARCHITECTURE.md`, `docs/FULFILLMENT.md`,
  `docs/REPO-MAP.md`, `docs/NOTION-FULFILLMENT.md`, root `ARCHITECTURE.md` document map, and
  `changes.md` to match verified current behavior (particularly: allocation/dashboard are now
  implemented; sources are `api`/`shopify`; no `carrier_failed` exception row today; webhook
  registration exists; `API_PORT` default and tooling gaps).
- Published the learning path to Notion under the existing Fulfillment Automation page: hub
  "Engineering Learning Path — Fulfillment Platform" + 6 chapter pages. See `changes.md` entry
  dated 2026-12-25 for exact validation details.
