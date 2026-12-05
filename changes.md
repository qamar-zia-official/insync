# changes.md

Append-only history of every project modification (AGENTS.md §9). Never replace or summarize
earlier entries. Newest entries go at the **bottom**.

Entry format:

```
## YYYY-MM-DD — <title>
- **What changed:**
- **Why:**
- **Modules / versions affected:**
- **Contract / schema / migration implications:**
- **Tests / verification performed:**
- **Known limitations / follow-up:**
```

---

## 2026-10-17 — Phase −1: architecture and build-plan documentation (docs only)

- **What changed:** Added documentation files only. No source, config, schema, or test
  changed.
  - Root: `ARCHITECTURE.md`, `CONVENTIONS.md`, `PLAN.md`, `changes.md` (this file).
  - Apps: `apps/api/ARCHITECTURE.md`, `apps/web/ARCHITECTURE.md`.
  - Packages: `ARCHITECTURE.md` for `contracts`, `application`, `db`, `integrations`;
    `INSTRUCTIONS.md` for `domain`, `tasks`, `auth`, `env`, `ui`, `eslint-config`,
    `typescript-config`.
  - Existing `AGENTS.md`, `apps/web/AGENTS.md`, `README.md` were **not** modified.
- **Why:** AGENTS.md §5 and §10 require an `ARCHITECTURE.md` per major app/subsystem and a
  documented implementation pattern before code. The request was to define the architecture,
  the build order, and every function/connector/validator/form/action pattern first, with no
  implementation in this run.
- **Modules / versions affected:** none at runtime. The docs define `v1` as the first version of
  api, contracts, application, db repositories, connectors, task payloads, and dashboard
  features.
- **Contract / schema / migration implications:** none made. Planned (not applied): new
  packages `domain`, `contracts`, `application`, `db`, `auth`, `env`, `tasks`; explicit
  `exports` maps; expand-only migrations from Phase 2 onward.
- **Findings recorded from inspecting the upload (not yet fixed; scheduled in PLAN Phase 0):**
  1. README describes Phases 1–6 as built with ~13 packages; the upload and `bun.lock`
     contain only `apps/api`, `apps/web`, `@repo/eslint-config`, `@repo/integrations`,
     `@repo/typescript-config`, `@repo/ui`. `packages/integrations/src` is empty.
  2. `apps/api` is the Vercel "Hello Hono" starter (package name `hono`, stray
     `pnpm-workspace.yaml`, npm/Vercel README, no scripts); `apps/web` is the unmodified
     create-next-app page with no `typecheck`/`test` scripts.
  3. Version drift: `typescript` 7.0.2 (root) vs `^5` (web); `@types/node` `^26` vs `^20`;
     `eslint` 10.9.1 vs `^9` (web); `react` 19.3.0 (web) vs 19.2.8 (ui); `bun` 1.4.0 (root)
     vs 1.4.3 (web `packageManager`).
  4. `packages/ui` has a `generate:component` script with no Turbo generator.
  5. `AGENTS.md` conflicts with README on versioning, `contracts` vs `validation`, and a single
     `allocated_warehouse_id`; AGENTS.md was followed (ARCHITECTURE.md D-01–D-12).
  6. No `INSTRUCTIONS.md` or `ARCHITECTURE.md` existed anywhere before this change.
  7. The upload includes a populated `.env`; its values were not read into any document.
     Treat as exposed if the zip was shared.
  8. Shopify's own pages disagree on the duplicate-detection header (`X-Shopify-Event-Id` vs
     `X-Shopify-Webhook-Id`); ARCHITECTURE §6.1 chooses delivery-id dedupe plus event-id
     correlation and requires re-verification in Phase 2.
- **Tests / verification performed:** No code exists, so typecheck, lint, tests, and build
  were **not run** and nothing is claimed about them. Performed: read of AGENTS.md (root and
  web), README, package manifests, tsconfigs, `turbo.json`, `.env.example`; `.env` read for
  variable names only. A script check of the new documents ran: relative links and anchors,
  mentioned `ARCHITECTURE.md`/`INSTRUCTIONS.md` paths, and `CONVENTIONS §N` references all
  resolve (0 problems across 17 files). This checks internal consistency of the docs only; it
  does not verify the plan against running code.
- **Known limitations / follow-up:**
  - `node_modules` was not in the upload, so `apps/web/AGENTS.md`'s instruction to read
    `node_modules/next/dist/docs/` could not be followed. `apps/web/ARCHITECTURE.md` §0 lists
    what must be verified before any web code; Next.js API statements in that file are
    intentions, not confirmed facts.
  - New package folders contain only documentation until Phase 0 adds `package.json`. Not
    verified: whether `bun install` accepts the `packages/*` glob with directories lacking a
    `package.json` (it was not run). If it complains, move the docs in with their packages in
    Phase 0.
  - Open questions Q1–Q5 in `ARCHITECTURE.md` §8 use stated defaults until answered.
  - Third-party specifics (Trigger.dev v4 wait/token features, Better Auth options, Zod 4
    helper names, TanStack Query dependency) were not verified against current docs and must
    be checked in the phase that uses them.

## 2026-11-10 — Inventory subsystem v1 (Shopify connector)

- **What changed:** Implemented the provider-neutral inventory subsystem from `domain` through
  HTTP.
  - `@repo/domain`: inventory/sync/webhook entities, invariants (`computeAvailable`,
    `summarizeInventory`, sync-run and webhook state transitions), and the initial channel
    registry types.
  - `@repo/contracts/v1`: inventory, webhook and channel request/response schemas.
  - `@repo/application/v1`: ports (channel, organization, sync-run, inventory, webhook-event,
    inventory-source, inventory-webhook) and use cases (connect-channel, sync-inventory,
    apply-inventory-webhook, adjust-inventory-level, organization/channel reads, product/
    location/level listings, inventory summary, sync-run history). `errors.ts` maps faults to
    `AppError`; `testing/fakes.ts` provides in-memory repositories.
  - `@repo/db`: organizations/channels/channel-credentials schema; inventory projection
    (products, variants, locations, levels, adjustments, sync runs) and webhook claims;
    scope-first Drizzle repositories and row mappers.
  - `@repo/integrations/shopify/v1`: pinned API `2026-10`, GraphQL snapshot + inventory writes,
    OAuth connector, HMAC webhook verification/translation; credential resolution injected.
  - `@repo/api`: env loading, bearer auth, error envelope, OAuth install/callback, webhook
    intake, and versioned inventory/sync/organization/channel routes; `composition.ts` wires
    repositories and connectors.
- **Why:** Deliver the first implemented stage of the fulfillment lifecycle (inventory
  visibility and reliable webhook-driven updates) with versioned contracts, tenant scoping and
  idempotency per AGENTS §2–§9.
- **Modules / versions affected:** `domain`, `contracts/v1`, `application/v1`, `db`,
  `integrations/shopify/v1`, `apps/api` (all new or newly populated). V1 only; no V2.
- **Contract / schema / migration implications:** New tables and a generated migration
  (`drizzle/20261112172138_organizations_channels`, later regenerated during the channel
  refactor) replace the single `shopify_session` table. Neo HTTP constraints are the idempotency
  mechanism: `(provider, external_id)`, `(channel_id, external_id)`,
  `(channel_id, delivery_id)`.
- **Tests / verification performed:** `turbo run typecheck` (7 packages), `turbo run test`
  (domain, contracts, application, integrations, api), and `turbo run lint` all passed on
  2026-11-12 after the companion channel/organization refactor.
- **Known limitations / follow-up:** No live Neon/Shopify integration test; repository SQL is
  typechecked but not exercised against a database. OAuth install is public and binds an
  organization via a signed short-lived cookie rather than a full authenticated session.
  Orders, allocation, shipments and returns remain out of scope.

## 2026-11-12 — Refactor stores into organizations + channels

- **What changed:** Replaced the `store` concept with a two-level model: an `Organization`
  (tenant) owns `Channel`s (provider-connected shops).
  - Domain: added `organization.ts` and `channel.ts` (`PROVIDERS`, `ProviderKey`,
    `ChannelScope { organizationId, provider, externalId }`, `ChannelIdentity`, scope helpers);
    renamed store inventory types to `ChannelRecord`/`ChannelCredentials`/`CHANNEL_STATUSES`;
    `SyncRunRecord.channelId`.
  - Contracts: removed `store.schema.ts`; added `channel.schema.ts` (organization, channel,
    id params, responses); inventory schemas use channel params and `channelId`.
  - Application: added `OrganizationRepository` and `ChannelRepository` ports; renamed/added
    organization and channel use cases; sync/apply/adjust use `ChannelScope`; webhook input now
    carries `provider` + `externalId` and resolves the owning organization from the registry;
    fakes and tests updated, including unknown-channel routing.
  - DB: schema now `organizations`, `channels`, `channel_credentials`; every inventory/webhook
    row uses `channel_id`; repositories renamed/added (`channel.repository.ts`,
    `organization.repository.ts`, `resolveChannel`/`requireChannelId`), and channel upsert
    rejects reassigning a channel owned by another organization.
  - Integrations: `ChannelScope`; webhook verification returns provider/externalId.
  - API: routes moved under
    `/v1/organizations/:organizationId/channels/:channelId/...`; added organization/channel
    routes; webhook routes resolve by identity; OAuth install requires `organizationId` and
    verifies a signed state cookie at callback.
  - Docs and `changes.md` updated.
- **Why:** The user clarified that the prior "store" is a channel whose parent is an
  organization. The old registry conflated tenancy with provider identity and could not model
  multiple channels per tenant.
- **Modules / versions affected:** `domain`, `contracts/v1`, `application/v1`, `db`,
  `integrations/shopify/v1`, `apps/api`, docs. V1 contracts changed before any external
  consumer existed; no V2 created.
- **Contract / schema / migration implications:** Discarded the unapplied
  `20261110111139_elite_maginty` migration and regenerated
  `drizzle/20261112172138_organizations_channels`. The SQL creates `organizations`, `channels`,
  `channel_credentials`, inventory tables and webhook claims, seeds a `default` organization
  from legacy `shopify_session` rows (one channel and credentials per shop), then drops the
  legacy table. `channels` is globally unique on `(provider, external_id)` so webhooks resolve
  without an organization in the payload; `channel_credentials` is unique per channel.
- **Tests / verification performed:** `bunx turbo run typecheck` — 7/7 packages successful;
  `bunx turbo run test` — domain 4, contracts 5, application 10 (3 new organization/channel
  tests), integrations 4, api 5 passed; `bunx turbo run lint` — web and ui passed (cached).
  Migration SQL was reviewed, not applied to a database.
- **Known limitations / follow-up:** OAuth install remains a public endpoint; the signed cookie
  prevents state tampering but not an attacker initiating an install for an arbitrary existing
  organization. A real login/authorization gate before install is required. No DB integration
  suite was added. `db:push` was not run.

## 2026-11-12 — Stateless Shopify OAuth callback

- **What changed:** Replaced the cookie-based Shopify OAuth flow in
  `apps/api/src/routes/shopify.ts` with a stateless flow driven by the callback query.
  - `/shopify/install?shop=…&org=…` validates the shop and organization, then redirects to
    Shopify's `/admin/oauth/authorize` with a signed `state` containing
    `{ organizationId, shop, issuedAt, nonce }`. No cookie is set.
  - `/shopify/callback` verifies Shopify's `hmac` over the sorted query parameters, verifies
    the signed `state` signature, expiry and shop match, exchanges `code` at
    `/admin/oauth/access_token`, and connects the channel to the organization from `state`.
  - Removed the cookie write/read/delete code and the dependency on
    `shopify.auth.callback` (which requires a state cookie that Shopify does not return when the
    install is initiated outside our `/shopify/install` redirect).
- **Why:** The prior callback could not complete real installs because Shopify only returns
  `code`, `hmac`, `host`, `shop`, `state`, `timestamp`; it does not return our install cookie,
  and its `state` is the OAuth nonce, not the organization.
- **Modules / versions affected:** `apps/api` (`routes/shopify.ts`), API docs, inventory docs.
  No contract, schema or migration change. V1 only.
- **Contract / schema / migration implications:** None. The organization is carried in the
  signed OAuth `state`; channels remain unique on `(provider, external_id)`.
- **Tests / verification performed:** `bun run typecheck` in `apps/api` passed; API tests
  passed 8/8, including 3 new OAuth route tests (install redirect has no cookie and a signed
  state, callback verifies/exchanges/binds, tampered HMAC is rejected). The HMAC message
  construction mirrors `@shopify/shopify-api` (`ProcessedQuery`: sorted keys, URL-encoded query,
  `+` normalised to `%20`).
- **Known limitations / follow-up:** `/shopify/install` is still unauthenticated, so a caller can
  request a signed state binding their shop to an existing organization if they know its id.
  Add a dashboard-authenticated install initiation (or pending-install table) before production.
  Shopify-initiated installs without `org` are rejected. The state signature uses
  `SHOPIFY_CLIENT_SECRET`; rotating that secret invalidates in-flight states.

## 2026-11-30 — Durable pending Shopify installs

- **What changed:** Replaced the signed-state-only OAuth initiation with a persisted
  `pending_installs` lifecycle.
  - `GET /shopify/install?shop=…&org=…` now creates a pending row with organization, provider,
    shop, random `state`, scopes, redirect URI, request id, user agent and a 10-minute expiry,
    then redirects to Shopify with that state. Starting another install for the same
    organization and shop revokes older `pending` rows.
  - `GET /shopify/callback` still verifies Shopify's query HMAC, then atomically claims the row
    matching `state` + `provider` + `shop` where it is `pending` and unexpired. Only the claimed
    row's organization is used to connect the channel.
  - On successful token exchange the row becomes `consumed`, stores the callback host/provider
    timestamp and links the created channel. Token-exchange or connection failures record
    `failed` plus a short reason. Authorization codes, HMACs and access tokens are not stored.
- **Why:** The organization must come from a durable dashboard-created install intent, not from
  the callback query. The table also makes state/shop matching auditable and prevents concurrent
  callbacks from completing one install more than once.
- **Modules / versions affected:** `@repo/domain` (pending install record), `@repo/application/v1`
  (repository port + create/claim/complete/fail use cases + fake), `@repo/db` (schema,
  repository, mapper), `apps/api` (Shopify routes + composition + tests), docs. V1 only.
- **Contract / schema / migration implications:** New table `pending_installs` with unique
  `state`, org/shop status index and expiry index. Migration
  `packages/db/drizzle/20261130125550_brainy_alice` was generated; it was reviewed, not applied.
  No public API contract change.
- **Tests / verification performed:** `bunx turbo run typecheck` — 12/12 tasks successful;
  `bunx turbo run test` — domain 4, contracts 5, application 16 (6 new pending-install tests),
  integrations 4, api 11 (6 OAuth route tests) passed. Route tests cover pending creation,
  successful claim/exchange/consume, tampered HMAC, shop mismatch, replay protection,
  revocation of an older pending install and token-exchange failure recording.
- **Known limitations / follow-up:** `/shopify/install` is still public; the table records the
  intent but does not authenticate the dashboard caller. A caller who knows an organization id
  can still create a pending install for it. Add dashboard/operator authentication before
  production. `processing` rows left by a crash are not swept automatically; a cleanup job can
  expire or fail stale claims. The migration has not been applied to a database.

## 2026-12-05 — Shopify provider read routes and connector hardening

- **What changed:**
  - Hardened `packages/integrations/src/shopify/v1/inventory.connector.ts`:
    - product variants and inventory levels now follow their nested cursors instead of relying
      on a single oversized nested page;
    - outer page sizes are capped and inner page sizes are derived so nested query cost stays
      within Shopify's budget;
    - page loops detect repeated cursors and enforce a page limit.
  - Made provider response schemas tolerant of missing/null connections, page info, edges and
    quantity sets, while still rejecting malformed nodes with field-path diagnostics.
  - `packages/integrations/src/shopify/v1/graphql.ts` now preserves up to five GraphQL error
    messages/codes in `AppError.context.graphQlErrors` and maps `THROTTLED` to `rate_limited`.
  - Extended the `InventorySource` port with cursor-page reads for products, locations and
    inventory levels; implemented them in the Shopify connector and the application fake.
  - Added authenticated live Shopify read routes:
    - `GET /v1/organizations/:organizationId/channels/:channelId/shopify/products`
    - `GET /v1/organizations/:organizationId/channels/:channelId/shopify/locations`
    - `GET /v1/organizations/:organizationId/channels/:channelId/shopify/levels`
    - `GET /v1/organizations/:organizationId/channels/:channelId/shopify/inventory`
  - Corrected v1 route mounting: inventory and sync routes now live under `/organizations`, so
    their documented paths match the actual URLs.
  - Removed unauthenticated debug endpoints (`/get-channel`, `/get-credentials`,
    `/shopify/list`) and debug logging that printed inventory snapshots, channel ids and the
    database URL.
  - Added `docs/ARCHITECTURE.md` with the current package map and end-to-end request lifecycle.
- **Why:** Location and inventory-item GraphQL pages were failing while product pages worked.
  The likely causes were opaque GraphQL failures, ignored nested pagination and query cost above
  Shopify's limit. The new routes expose provider reads directly, scoped and authenticated by
  organization and channel.
- **Modules / versions affected:** `@repo/integrations` (Shopify v1 connector/schema/graphql),
  `@repo/application` (inventory source port and fake), `@repo/contracts` (cursor page and
  provider read schemas), `apps/api` (v1 routes, router, params, composition), docs. V1 only.
- **Contract / schema / migration implications:** Added `CursorPageQuerySchema`,
  `CursorPageSchema`, provider product/location/level/snapshot schemas and response types. No
  database schema or migration change; the pending-install migration remains unapplied. Existing
  v1 local projection routes keep their response shapes but their paths now include
  `/organizations` as documented.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful. Test counts: domain 4, contracts 5, application 16, integrations 9 (5 new
  connector tests), api 17 (6 new provider route tests). Connector tests cover empty responses,
  nested pagination, missing quantities, GraphQL error context and invalid-response paths; route
  tests cover cursor pagination, locations, levels, snapshot, authentication and non-Shopify
  rejection.
- **Known limitations / follow-up:** `/shopify/install` remains public. No live Shopify request
  was executed and no database integration suite exists. The snapshot route is unpaginated and
  intended for bounded catalogs. `packages/integrations/src/shopify/v1/oauth.connector.ts` is
  still wired in composition but unused by the routes.

## 2026-12-05 — Restored accidentally deleted `apps/api/src`

- **What changed:** Reconstructed the deleted `apps/api/src` tree from the recorded session
  history (write payloads and later edits). Restored app, composition, env, lib, Shopify OAuth,
  v1 router/params, inventory/sync/webhook/organization routes, and API tests. Removed the
  obsolete `v1/routes/stores.ts` again after recovery.
- **Why:** The directory contents were deleted outside the repository workflow; most files were
  untracked, so `git restore` could not recover them.
- **Modules / versions affected:** `apps/api` only. No contract, schema, migration or package
  behavior changed.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful; API tests 17/17 passing.
- **Known limitations / follow-up:** Recovery relies on the available session history; review
  the restored files before committing. No database or live Shopify verification was performed.
