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
      inventory.ts               # products, variants, locations, levels, adjustments, sync runs
      webhook-events.ts
    repositories/v1/
      index.ts
      scope.ts                   # resolveChannel / requireChannelId
      mappers.ts                 # row → domain record
      organization.repository.ts
      channel.repository.ts
      pending-install.repository.ts
      sync-run.repository.ts
      inventory.repository.ts
      webhook-event.repository.ts
```

## Rules

1. **Scope first.** Every inventory/sync/webhook method takes `ChannelScope`
   (`organizationId`, `provider`, `externalId`) and resolves it to an internal channel id
   through `requireChannelId`. No method accepts a bare channel id from a caller except
   `findById`, which still requires the owning organization id.
2. **Rows never leak.** Repositories return `@repo/domain` records; Drizzle row types stay
   inside this package. `mappers.ts` is the single conversion point.
3. **No provider vocabulary.** Tables store neutral columns (`external_id`,
   `inventory_item_external_id`). A provider connector translates its ids/values before the
   application layer.
4. **Constraints are the invariant.** Unique indexes on `(provider, external_id)`,
   `(provider, external_id)`, `(channel_id, external_id)` and `(channel_id, delivery_id)` are
   what make concurrent writes
   safe. Do not replace them with read-then-write checks.
5. **No interactive transactions.** `neon-http` does not support them. Use:
   - atomic single statements (`ON CONFLICT DO NOTHING RETURNING` for webhook claims);
   - atomic status updates for pending installs (`pending → processing`, only when unexpired);
   - `last_seen_sync_run_id` pruning for full-snapshot replacement;
   - `db.batch([…])` only when several statements must be submitted together.
6. **Timestamps.** Database columns are `timestamptz`; domain records expose ISO strings.
   `synced_at` records when the local projection was written; `provider_updated_at` records the
   provider's own timestamp.

## Full snapshot replacement

`createInventoryRepository().replaceSnapshot`:

1. upsert locations (needed before levels);
2. upsert products, then their variants, building an `inventoryItem → variantId` map;
3. upsert levels keyed by `(channel_id, inventory_item_external_id, location_id)`;
4. delete levels, variants, products, locations whose `last_seen_sync_run_id` is null or not the
   current run.

This is convergent rather than transactional: a crash leaves stale rows until the next run,
never silently duplicated rows. Deleting in dependency order makes the result independent of
`ON DELETE` cascades.

## Migrations

- `bun run db:generate` in this package; commit `drizzle/<timestamp>/migration.sql` and
  `snapshot.json`.
- New API versions do **not** imply new migrations (AGENTS §4.5).
- Prefer expand → backfill → contract. Migration `20261130071931_solid_kronos`
  creates `organizations`, `channels`, `channel_credentials` and the inventory projection,
  copies each legacy `shopify_session` row into a default organization (`slug = 'default'`) plus
  a channel and its credentials, then drops the legacy table. Review generated SQL before
  applying.
- `pending_installs` is created by migration `20261130125550_brainy_alice`. Its unique
  `state` index is the callback lookup invariant; `claim` is a single `UPDATE … WHERE
  status = 'pending' AND expires_at > now() RETURNING`, so concurrent callbacks cannot complete
  the same install twice.
- `db:push` is for local iteration only; production uses `db:migrate`.

## Adding a repository method

1. Add or extend the port in `@repo/application/src/v1/ports/`.
2. Add the Drizzle query here; keep it scoped and return domain records.
3. Add a mapper if a new row shape appears.
4. Add the method to the fake in `@repo/application/src/testing/fakes.ts`.
5. Test the use case against the fake; repository SQL is exercised by integration checks.
