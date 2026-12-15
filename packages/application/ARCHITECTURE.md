# packages/application — ARCHITECTURE

Package: `@repo/application`. Use cases and ports for the fulfillment subsystem, versioned by
folder. It depends only on `@repo/domain`; it never imports `contracts`, `db` or `integrations`.

## Layout

```
src/
  v1/
    ports/                 # interfaces owned by the application layer
      clock.port.ts
      id-generator.port.ts
      logger.port.ts
      organization.repository.port.ts
      channel.repository.port.ts
      pending-install.repository.port.ts
      webhook-event.repository.port.ts
      order.repository.port.ts
      exception.repository.port.ts
      wms-event.repository.port.ts
      warehouse-management-system.port.ts
      warehouse.repository.port.ts
      distance-service.port.ts
      shipping.port.ts
      notification-sender.port.ts
      order-webhook.port.ts
    use-cases/
      create-organization.use-case.ts
      get-organization.use-case.ts
      list-organizations.use-case.ts
      connect-channel.use-case.ts
      create-pending-install.use-case.ts
      claim-pending-install.use-case.ts
      complete-pending-install.use-case.ts
      fail-pending-install.use-case.ts
      get-channel.use-case.ts
      list-channels.use-case.ts
      ingest-orders.use-case.ts
      allocate-order.use-case.ts
      submit-order.use-case.ts
      select-shipment.use-case.ts
      apply-tracking-update.use-case.ts
      apply-tracking-webhook.use-case.ts
      cancel-order.use-case.ts
      apply-wms-event.use-case.ts
      apply-order-webhook.use-case.ts
      list-orders.use-case.ts
      get-order.use-case.ts
      list-exceptions.use-case.ts
      resolve-exception.use-case.ts
    index.ts
  testing/                 # in-memory fakes, exported as @repo/application/testing
  index.ts
```

## Use-case pattern

Every use case is a factory:

```ts
export interface XDeps { /* ports only */ }
export interface XInput { /* explicit fields */ }
export type XOutcome =
  | { readonly kind: "done"; … }
  | { readonly kind: "not_found" };           // expected business outcomes
export type X = (input: XInput) => Promise<XOutcome>;

export function createX(deps: XDeps): X {
  return async function x(input) { … };
}
```

Rules:

- **Expected outcomes return** as `kind`-tagged unions. **Faults throw** `AppError` from
  `@repo/domain`. `AppError` prints its `code`, `retryable`, `context` and cause chain in its
  message/stack; the client-facing envelope uses `publicMessage` (see
  `packages/domain/src/errors/app-error.ts`).
- Time comes from `Clock`, never `Date.now()`. Ids come from `IdGenerator` if generated in the
  application layer (order/item ids are database-generated).
- **Lifecycle changes go through `OrderRepository.transition`**, which enforces the allowed
  `from` set with a compare-and-set update. Use cases do not write status directly.
- **Evidence on failure.** `submitOrder` opens a `wms_rejected`/`wms_failed` exception;
  `applyWmsEvent` records a failed claim and opens `invalid_transition` on impossible events;
  `cancelOrder` records `cancellation_failed` when the WMS refuses.
- **Idempotency at the claim.** Provider webhooks use the `webhook_events` unique constraint;
  WMS webhooks use `wms_events`; orders use `(organization_id, source, external_order_id)`.
  These are repository constraints, not pre-reads in the use case.
- **Provider payloads stay out.** `OrderWebhookEvent`, `WmsEventPayload`, Shippo rates/labels
  and Mapbox distances are neutral shapes; integrations translate provider payloads into them.
- **Allocation is a selection, not a decision.** `allocateOrder` produces feasible candidates
  (single-warehouse or a nearest-first greedy split) and applies the ranking rules
  (fewest groups, then distance). `selectShipment` applies the shipping preference to Shippo
  rates and purchases the label.
- No HTTP concepts: no status codes, headers, request ids or Zod request parsing. The API layer
  owns all of that.

## Versioning

`v1` is frozen once released. A different input/output contract or materially different
behaviour becomes `src/v2/` with its own ports/use-cases/tests; old versions keep working.

## Testing

`src/testing/fakes.ts` provides deterministic implementations of every port:

- `createFixedClock`, `createSequentialIdGenerator`, `createCapturingLogger`;
- fake organization/channel/pending-install/webhook-event repositories;
- fake order/exception/WMS-event/warehouse repositories;
- `createFakeWms` (records submissions/cancellations and supports configurable stock);
- `createFakeShippingProvider` (scriptable rates, label purchases, tracking);
- `createFakeNotificationSender`.

Use-case tests use only the fakes and assert on both the outcome and the recorded state/evidence.
