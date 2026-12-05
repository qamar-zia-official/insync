# packages/application — ARCHITECTURE

Package: `@repo/application`. Use cases and ports for the inventory subsystem, versioned by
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
      sync-run.repository.port.ts
      inventory.repository.port.ts
      inventory-source.port.ts
      inventory-webhook.port.ts
      webhook-event.repository.port.ts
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
      sync-inventory.use-case.ts
      apply-inventory-webhook.use-case.ts
      adjust-inventory-level.use-case.ts
      list-products.use-case.ts
      list-locations.use-case.ts
      list-levels.use-case.ts
      inventory-summary.use-case.ts
      list-sync-runs.use-case.ts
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
  `@repo/domain`.
- Time comes from `Clock`, never `Date.now()`. Ids come from `IdGenerator` if generated in the
  application layer (sync run ids are database-generated).
- **Provider-first writes.** `adjustInventoryLevel` calls the provider before the local update;
  `syncInventory` pulls before replacing the projection.
- **Evidence on failure.** `syncInventory` records a failed run, `applyInventoryWebhook` records
  a failed claim, then both rethrow so the caller can retry.
- **Idempotency at the claim.** Webhook idempotency is the repository's unique constraint, not
  a pre-read in the use case. Pending OAuth installs use the same rule: `claim` is one atomic
  `pending → processing` update, and a claimed install can only complete or fail once.
- No HTTP concepts: no status codes, headers, request ids or Zod request parsing. The API layer
  owns all of that.

## Versioning

`v1` is frozen once released. A different input/output contract or materially different
behaviour becomes `src/v2/` with its own ports/use-cases/tests; old versions keep working.

## Testing

`src/testing/fakes.ts` provides deterministic implementations of every port:

- `createFixedClock`, `createSequentialIdGenerator`, `createCapturingLogger`;
- fake organization/channel/sync-run/inventory/webhook-event repositories;
- `createFakeInventorySource` (records writes) and a registry.

Use-case tests use only the fakes and assert on both the outcome and the recorded state/evidence.
