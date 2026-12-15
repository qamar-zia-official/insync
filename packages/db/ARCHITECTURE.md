# packages/db — ARCHITECTURE

Package: `@repo/db`. Adapter that implements `@repo/application/v1` persistence ports with
Drizzle ORM on the Neon HTTP driver.

## Layout

```
packages/db/
  drizzle.config.ts              # schema ./src/schema/schema.ts, out ./drizzle
  drizzle/                       # append-only migrations + snapshots
  src/
    client.ts                    # createDatabase(url) → drizzle(url)
    index.ts                     # client + schema + repositories barrels
    schema/
      schema.ts                  # barrel only; drizzle-kit points here
      organizations.ts
      channels.ts
      channel-credentials.ts
      pending-installs.ts
      orders.ts                  # orders, items, events, shipments, exceptions, wms events
      warehouses.ts
      webhook-events.ts
    repositories/v1/
      index.ts
      scope.ts                   # resolveChannel / requireChannelId
      mappers.ts                 # row → domain record
      organization.repository.ts
      channel.repository.ts
      pending-install.repository.ts
      order.repository.ts
      warehouse.repository.ts
      exception.repository.ts
      wms-event.repository.ts
      webhook-event.repository.ts
```

## Rules

1. **Scope first.** Order, exception, and shipment methods require the owning
   `organizationId`. A bare order/exception id is never enough to cross a tenant boundary.
   Channel/webhook methods take a `ChannelScope` and resolve it to an internal channel id through
   `requireChannelId`.
2. **Rows never leak.** Repositories return `@repo/domain` records; Drizzle row types stay
   inside this package. `mappers.ts` is the single conversion point.
3. **No provider vocabulary.** Tables store neutral columns (`external_id`,
   `external_order_id`, `wms_order_id`). Provider connectors translate their payloads before the
   application layer.
4. **Constraints are the invariant.** Unique indexes on `(provider, external_id)`,
   `(organization_id, source, external_order_id)`, `(order_id)` for shipments,
   `(organization_id, event_id)` for WMS events, and `(channel_id, delivery_id)` for webhook
   claims make concurrent writes safe. Do not replace them with read-then-write checks.
5. **No interactive transactions.** `neon-http` does not support them. Use:
   - atomic single statements (`ON CONFLICT DO NOTHING RETURNING` for claims and idempotent
     order creation);
   - compare-and-set status updates (`UPDATE … WHERE status = ANY(from) RETURNING`) so a
     concurrent transition loses cleanly;
   - ordered follow-up writes that are safe to repeat.
6. **Timestamps.** Database columns are `timestamptz`; domain records expose ISO strings.
   `created_at`/`updated_at` are database defaults; lifecycle timestamps are set by the
   transition that first reaches the state.

## Order persistence

`createOrderRepository`:

- `createIfAbsent` inserts the order with `ON CONFLICT DO NOTHING` on
  `(organization_id, source, external_order_id)` and inserts items only when it created the
  order. A conflict returns the existing order with its items.
- `findById` / `findByExternalId` / `list` load order items in a second scoped query.
- `transition` reads the current row, then updates only when the current status is in the
  allowed `from` set. It preserves the first `submittedAt`, `shippedAt`, `deliveredAt`, and
  `cancelledAt`.
- `appendEvent` and `listEvents` provide the append-only audit trail.
- `upsertShipment` is unique per order and preserves previously recorded carrier/tracking data
  when a later `delivered` event omits it.

The initial write is not a transaction because the Neon HTTP driver has none. A crash between
the order insert and item insert can leave an order with no items; recovery should be an explicit
follow-up rather than silently deleting the order.

## WMS event idempotency

`wmsEvents.claim` inserts with `ON CONFLICT DO NOTHING` on `(organization_id, event_id)`. The
application marks the claim `processed` or `failed`. A crash after claiming but before marking
leaves the row `processing`, which currently blocks the same `eventId` on retry as a duplicate.
This is a known V1 limitation; operators must reconcile or use a new event id.

## Migrations

- `bun run db:generate` in this package; commit `drizzle/<timestamp>/migration.sql` and
  `snapshot.json`.
- New API versions do **not** imply new migrations (AGENTS §4.5).
- Prefer expand → backfill → contract.
- Migration `20261130071931_solid_kronos` creates `organizations`, `channels`,
  `channel_credentials` and copies legacy `shopify_session` rows into a default organization.
- Migration `20261130125550_brainy_alice` creates `pending_installs`.
- Migration `20261211094506_even_human_robot` drops the inventory projections and creates
  `orders`, `order_items`, `order_events`, `shipments`, `order_exceptions`, and `wms_events`.
- Migration `20261215052444_mixed_bishop` adds `warehouses` plus the `shipping_preference` and
  `fulfillment_plan` columns on `orders` (additive, backward compatible).
- Review generated SQL before applying.
- `db:push` is for local iteration only; production uses `db:migrate`.

## Adding a repository method

1. Add or extend the port in `@repo/application/src/v1/ports/`.
2. Add the Drizzle query here; keep it scoped and return domain records.
3. Add a mapper if a new row shape appears.
4. Add the method to the fake in `@repo/application/src/testing/fakes.ts`.
5. Test the use case against the fake; repository SQL is exercised by integration checks.
