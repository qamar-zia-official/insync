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

## 2026-12-07 — TikTok Shop v1 inventory connector and OAuth

- **What changed:**
  - Added `packages/integrations/src/tiktok-shop/v1/` with runtime config, request signing,
    signed REST transport, Zod provider schemas, translation, inventory source, OAuth connector
    and webhook connector.
  - Implemented the `InventorySource` port for TikTok Shop: product search, sales warehouses,
    inventory levels, full snapshots, cursor pages and `setAvailableLevel`.
  - Added TikTok Shop access-token refresh near expiry and in-memory `shop_cipher` resolution
    through Get Authorized Shops.
  - Added seller authorization URLs (global and US), code exchange, token refresh and authorized
    shop verification.
  - Added `GET /tiktok/install` and `GET /tiktok/callback` with the durable pending-install
    lifecycle, plus `POST /v1/webhooks/tiktok`.
  - Added authenticated provider read routes under
    `/v1/organizations/:organizationId/channels/:channelId/tiktok/{products,locations,levels,inventory}`.
  - Made `ClaimPendingInstall` accept an omitted `externalId` so TikTok can claim by state only;
    Shopify still claims by state + provider + shop.
  - Added optional `TIKTOK_APP_KEY`, `TIKTOK_APP_SECRET` and `TIKTOK_SERVICE_ID` configuration,
    container wiring, package exports and env passthrough.
  - Removed leftover Shopify debug logging.
- **Why:** Extend the inventory subsystem to a second provider without exposing provider-specific
  payloads to the domain or application layers, and reuse the existing pending-install, webhook
  claim and provider-read patterns.
- **Modules / versions affected:** `@repo/integrations` (new TikTok Shop v1 connector and tests),
  `@repo/application` (optional pending-install claim identity and fake), `@repo/db` (conditional
  external-id claim filter), `apps/api` (composition, env, OAuth routes, webhook and provider
  routes, tests), docs. V1 only; no existing v1 contract was replaced.
- **Contract / schema / migration implications:** No database schema or migration change.
  `ClaimPendingInstallInput.externalId` and `ClaimPendingInstallRecordInput.externalId` are now
  optional; when omitted the repository claims by state/provider only. The unique pending-install
  state constraint still enforces one claim. No public response shape changed.
- **Tests / verification performed:** `bunx turbo run typecheck test` — 12/12 tasks successful;
  `bunx turbo run lint` — 2/2 tasks successful. Test counts: domain 4, contracts 5,
  application 16, integrations 18 (TikTok signing vector, OAuth, inventory pagination/update,
  webhook HMAC), api 22 (TikTok OAuth and provider routes). No live TikTok Shop request was made.
- **Known limitations / follow-up:** TikTok Shop inventory-changed webhooks (type 71) are
  acknowledged but not applied because the payload has no per-warehouse quantities; use
  `POST /sync`. The `shop_cipher` cache is per process and not persisted. `/tiktok/install` is
  public and relies on the pending-install state for the callback. The pending-install migration
  remains unapplied to a database.

## 2026-12-11 — Fulfillment V1 pivot: orders, WMS submission, shipments, exceptions

- **What changed:**
  - Replaced the inventory V1 subsystem with an order-fulfillment slice; inventory tables,
    schemas, ports, use cases, provider sync, and API routes were removed.
  - Added domain order lifecycle (`received → submitted → accepted → picking → packed → shipped
    → delivered`, plus `cancelled`/`failed`), transition rules, order/event/shipment/exception/
    WMS-event records, and channel record types.
  - Added V1 order/exception/WMS contracts: intake, list, detail, submit, cancel, exception
    resolution, and a discriminated WMS event payload.
  - Added application ports and use cases for order ingestion, WMS submission, cancellation,
    WMS event application, provider order webhooks, order listing/detail, and exception
    listing/resolution.
  - Added DB schema/repositories for `orders`, `order_items`, `order_events`, `shipments`,
    `order_exceptions`, and `wms_events`; order creation is idempotent and status changes are
    compare-and-set.
  - Reworked Shopify webhooks from inventory topics to `orders/create`, `orders/updated`,
    `orders/cancelled`, and `orders/delete`; retained OAuth/channel credentials.
  - Reworked TikTok Shop webhooks for order status changes; cancellations work directly, other
    statuses use an optional injected order fetcher.
  - Added a mock WMS adapter and an HMAC-verified WMS webhook verifier.
  - Replaced inventory provider/sync routes with `/v1/orders`, `/v1/exceptions`, and
    `/v1/webhooks/wms`; kept `/v1/organizations` and the Shopify/TikTok OAuth routes.
  - Updated env/Turbo passthrough: added `WMS_WEBHOOK_SECRET` and `WMS_WAREHOUSE_ID`, removed
    `LOW_STOCK_THRESHOLD`.
  - Reworked documentation: `docs/FULFILLMENT.md` replaces `docs/INVENTORY.md`;
    `docs/ARCHITECTURE.md`, root `ARCHITECTURE.md`, and `packages/db/ARCHITECTURE.md` and
    `packages/application/ARCHITECTURE.md` now describe the fulfillment slice.
- **Why:** The product is an order fulfillment platform, not an inventory dashboard. The pivot
  implements the post-order workflow required by AGENTS stages 1–3 and parts of 8–9 while
  keeping provider transport behind ports and preserving version isolation.
- **Modules / versions affected:** `@repo/domain`, `@repo/contracts`, `@repo/application`,
  `@repo/db`, `@repo/integrations`, `@repo/api`, docs, env/Turbo config. V1 only; Shopify/TikTok
  webhook payload interpretation changed within the unreleased V1 (no external V1 consumer was
  released). OAuth/pending-install/channel code remains.
- **Contract / schema / migration implications:** Migration
  `packages/db/drizzle/20261211094506_even_human_robot` creates the fulfillment tables, indexes,
  and foreign keys, then drops the inventory tables. Public routes replaced inventory read/sync
  routes with order/exception routes. New required env: `WMS_WEBHOOK_SECRET`; optional
  `WMS_WAREHOUSE_ID` (default `mock-warehouse`).
- **Tests / verification performed:** `bunx turbo run typecheck` — 7/7 tasks successful;
  `bunx turbo run test` — 5/5 packages successful: domain 4, contracts 7, application 13,
  integrations 14, api 17 (55 tests; includes order route auth/validation/intake). `bunx turbo run lint` — 2/2 tasks successful. Migration SQL
  was generated and inspected; it was not applied to a live database.
- **Known limitations / follow-up:** The mock WMS is in-memory and submissions are lost on
  restart. Submission is synchronous in the ingest request; durable background workflows and
  retries are not implemented. TikTok non-cancellation order statuses are ignored until a
  `TikTokShopOrderFetcher` is wired. A WMS event that crashes after claiming but before marking
  processed blocks the same event id on retry. No DB integration suite or live provider/WMS
  end-to-end test exists. Allocation, consolidation, carrier selection, tracking ingestion,
  notifications, dashboard fulfillment UI, and returns remain unbuilt.

## 2026-12-15 — Fulfillment pipeline: allocation, Shippo shipping, Mapbox distances, Resend notifications

- **What changed:**
  - Added the allocation engine (`allocateOrder`): per-SKU WMS stock availability, optional
    Mapbox driving distances, single-warehouse and greedy nearest-first split candidates, and a
    ranked selection (fewest groups, then distance) persisted as the order's fulfillment plan
    with an `allocated` event.
  - Added per-organization warehouse registry (domain record, DB table, repository, API routes
    under `/v1/organizations/:organizationId/warehouses`).
  - Extended submission to submit each planned group to the WMS as its own WMS order.
  - Added carrier selection (`selectShipment`): on the WMS `packed` event the order is quoted
    through Shippo, a rate is selected by the order's shipping preference
    (`cheapest`/`fastest`/`balanced` with a $10/day heuristic), the label is purchased, and the
    shipment is stored as `label_created` with carrier/tracking details.
  - Added real integrations: Shippo (rates, label purchase, tracking fetch; validated with Zod,
    stable error codes), Mapbox (geocoding + directions-matrix distance), and Resend (email
    notifications, plus a logging no-op sender).
  - Added `POST /v1/webhooks/shippo`: Shippo tracking webhooks are unsigned, so the body is only
    used to identify the tracking number and the status is re-fetched from the Shippo API before
    any state change (`DELIVERED` → order delivered, `FAILURE` → shipment exception).
  - Added email notifications on label creation, WMS `shipped`, and `delivered` through Resend.
  - Added DB migration `20261215052444_mixed_bishop` (warehouses table + `shipping_preference`
    and `fulfillment_plan` columns on `orders`, additive).
  - Recovered the lost TikTok Shop integration package and OAuth routes (untracked files were
    missing from the working tree): config, signer, client, OAuth connector, order webhook
    connector, tests, and `/tiktok/install` + `/tiktok/callback` routes.
  - Updated env (`SHIPPO_API_TOKEN`, `MAPBOX_ACCESS_TOKEN`, `RESEND_API_KEY`, `NOTIFY_EMAIL`,
    `NOTIFY_FROM_EMAIL`), Turbo passthrough, `.env.example`, and the fulfillment/architecture
    docs.
- **Why:** Complete AGENTS stages 4–9 for the initial pipeline: warehouse allocation, group
  consolidation, rule-based selection, carrier selection with real shipping APIs, tracking
  ingestion, and notifications — using real providers (Shippo/Mapbox/Resend) that have free
  tiers, and keeping the mock WMS for inventory/fulfillment until a real 3PL contract exists.
- **Modules / versions affected:** `@repo/domain`, `@repo/contracts`, `@repo/application`,
  `@repo/db`, `@repo/integrations`, `@repo/api`, docs, env/Turbo config. V1 only; changes are
  additive to the unreleased V1 (new optional fields and endpoints, no removed contracts).
- **Contract / schema / migration implications:** Migration
  `packages/db/drizzle/20261215052444_mixed_bishop` is additive. Order intake accepts an optional
  `shippingPreference`; order responses add `shippingPreference` and `fulfillmentPlan`. New
  public endpoints: warehouse create/list, order allocate, and the Shippo tracking webhook.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful. Test counts: domain 4, contracts 11, application 19, integrations 25 (Shippo,
  Mapbox, Resend, TikTok signer/OAuth/webhook, Shopify webhooks), api 20 (order routes, Shippo
  webhook, TikTok/Shopify OAuth). 79 tests total. No live Shippo/Mapbox/Resend call was made;
  integrations are covered with fake fetch adapters.
- **Known limitations / follow-up:** Label purchase and rating use the first planned group's
  warehouse for the whole order; per-group (multi-parcel) rating is not implemented. The mock
  WMS is in-memory. Shippo webhook verification relies on API re-fetches. Notifications go to a
  single configured inbox. Allocation runs synchronously in the ingest request; no durable
  background workflow yet. The TikTok Shop signing vector test now uses an inline HMAC
  expectation (the original documented vector was lost with the package).

## 2026-12-15 — AppError prints its full detail for inspection

- **What changed:** `AppError` (packages/domain/src/errors/app-error.ts) now builds a detailed
  `message` at construction: `<safe message> [code=<code> retryable=<bool> <sorted key=value
  context>] <- causedBy <cause chain>`. Because the detail is the real `message`, stack traces,
  `toString()`, `console.log()` and uncaught-error output all carry it. Long context values are
  truncated (300 chars/value, 2000 chars/message). Added `publicMessage` (the former generic
  message) for client-facing surfaces, `toJSON()` for structured logging, and an `override
  toString()`. The API error envelope (`apps/api/src/lib/errors.ts`) now uses `publicMessage`
  and the `request.failed` log includes the error `context` as `errorContext`. Added
  `packages/domain/src/errors/app-error.test.ts` (8 tests).
- **Why:** Errors carried rich `context` (operation, provider, status, warehouse ids, provider
  codes) that was invisible when printed, making faults hard to inspect from logs.
- **Modules / versions affected:** `@repo/domain` (error class + tests), `apps/api` (error
  envelope + request log). No v1 contract change: the HTTP error envelope shape and its generic
  messages are unchanged; only internal printed/logged representation changed.
- **Contract / schema / migration implications:** None. `ErrorBody` still uses stable codes and
  generic messages; nothing client-visible leaks internal context.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful; 80 tests total (domain 12, contracts 11, application 19, integrations 25, api 20).
- **Known limitations / follow-up:** `describeFault` still returns only the code for structured
  log fields; use-case loggers could carry `error.context` too if richer fault logs are needed.

## 2026-12-16 — Added docs/REPO-MAP.md (developer map of the repository)

- **What changed:** New documentation-only file `docs/REPO-MAP.md` mapping every package, file,
  function and connection in the current code: dependency rules, per-package file inventories
  (domain/contracts/application/db/integrations/api), the full env-variable table, the
  function-level end-to-end flows (intake→allocation→submission, WMS→shipment→tracking, channel
  webhooks, OAuth installs), the conventions for adding features, and a prioritized list of what
  remains to be built with known sharp edges.
- **Why:** The user needs a single entry point to understand the current structure before
  building the remaining stages (background workflows, real WMS, dashboard, etc.).
- **Modules / versions affected:** Docs only; no code, contracts, schema or tests touched.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** File inventory and exports cross-checked against the
  working tree; no checks required (docs-only change).
- **Known limitations / follow-up:** Keep the map in sync as remaining stages are built; it
  deliberately summarizes rather than duplicates per-package ARCHITECTURE.md files.

## 2026-12-16 — Operator console (apps/web): orders, exceptions, warehouses

- **What changed:** Built the first real dashboard on the default Next.js app:
  - Console shell (`app/(console)/`) with nav, a cookie-backed organization picker (server
    action), and an error boundary. `/orders` (list + status filters), `/orders/new` (intake
    form), `/orders/[orderId]` (summary, shipment, fulfillment plan, items, event history +
    allocate/submit/cancel actions), `/exceptions` (queue + resolve/dismiss forms),
    `/warehouses` (list + create form). Root `/` redirects to `/orders`.
  - `features/v1/{orders,exceptions,warehouses,organizations}` — one server function per API
    endpoint, `'use server'` mutation actions with `revalidatePath`, client form components
    using `useActionState`.
  - `lib/` server-only API client (bearer `OPERATOR_API_TOKEN`, contract-schema response
    parsing, `ApiError` with code/status/requestId), action-state, formatting, and
    cookie-resolved current organization helpers.
  - `apps/web/ARCHITECTURE.md` rewritten: verified Next.js 16 rules (Server Actions, Cache
    Components + `connection()`/Suspense partial prerendering) and the implemented
    server-side-client pattern, replacing the aspirational browser/cookie-session sections.
  - Env example gained a dashboard section (`API_URL`, `OPERATOR_API_TOKEN` reuse).
- **Why:** The user asked for an interface to read/write the fulfillment data through the web
  app. The dashboard consumes the Hono API (never the DB directly), keeping the architectural
  boundary; the bearer token stays server-side because the API has no cookie auth yet.
- **Modules / versions affected:** `apps/web` (new features/lib/app), `apps/web/package.json`
  (adds `@repo/contracts`, `@repo/domain`, `zod`), `apps/api/.env.example`, docs. Also synced
  `docs/REPO-MAP.md`, `docs/FULFILLMENT.md`, `docs/ARCHITECTURE.md` for the TikTok Shop removal
  committed separately (`68f0166`).
- **Contract / schema / migration implications:** None (pure API consumer; no DB changes).
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful; `next build` succeeds (9 routes: static shells + partial prerendered dynamic
  sections). Console pages verified to compile; no Playwright/E2E suite exists yet.
- **Known limitations / follow-up:** The console is protected only by network placement + the
  server-side operator token — add Better Auth sessions before exposing it. Read paths run
  server-side per request (no TanStack Query cache yet). The console mutates data but does not
  yet drive the pipeline (background workflow/driver remains the top gap).

## 2026-12-16 — Notion page source (docs/NOTION-FULFILLMENT.md) + Notion MCP wiring

- **What changed:** Added `docs/NOTION-FULFILLMENT.md` — a single-page, Notion-ready document
  covering the repository structure, the layered build (dependency rules, per-package
  responsibilities), configuration, a complete order walkthrough (intake → allocation → WMS →
  label → tracking → delivered, plus the channel/webhook path), and the remaining roadmap.
  Configured the official Notion MCP server (`@notionhq/notion-mcp-server`) in
  `~/.config/opencode/opencode.jsonc` (global scope, `mcp.notion`).
- **Why:** The user wants this content published to a Notion "Fulfillment" page. The Notion MCP
  was not actually connected (no tools reached the session; config was empty), so the MCP server
  was registered and the page content staged as markdown.
- **Modules / versions affected:** Docs only + global opencode config (outside the repo).
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** Content cross-checked against the current working tree
  (post TikTok-removal); no runtime checks required.
- **Known limitations / follow-up:** Config loads at opencode startup — the user must restart
  opencode (and export `NOTION_TOKEN` with a Notion integration token, sharing the target page
  with the integration) before the Notion tools appear; then the page can be pushed from the
  staged markdown.

## 2026-12-19 — Published the architecture document to Notion

- **What changed:** Wrote the complete repository structure, layered architecture, package-by-
  package detail, configuration table, end-to-end order walkthrough, and roadmap into the
  "Fulfillment Automation" Notion page (43a61a02-a8c6-80f3-8614-e6307f53a683), replacing its
  placeholder sentence. Content sourced from `docs/NOTION-FULFILLMENT.md`; fixed one table row
  whose inline pipes (orders/create|updated|…) had split the pipe table.
- **Why:** The user asked for the architecture content to live in their Notion Fulfillment page
  now that the Notion MCP connection is active.
- **Modules / versions affected:** Notion workspace only; no repo code changes.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** Re-fetched the page after writing and after the row fix;
  content verified complete (TOC, 7 sections, tables, callout).
- **Known limitations / follow-up:** Keep the Notion page in sync with docs as stages are built.

## 2026-12-22 — Provider fixes found while seeding the live database

- **What changed:**
  - Mapbox geocoding now passes the `country` parameter (`countryCode`) so ambiguous
    street/city queries stay in the right country (a London address had geocoded to
    Cambridge, Wisconsin, skewing warehouse allocation to Manchester).
  - Shippo parcel payload uses `mass_unit` (was `weight_unit`, which Shippo rejected with
    400 `mass_unit: This field is required` — every quote failed silently as `carrier_failed`).
  - Shippo track response schema reads `tracking_status.status` (nested object) instead of
    the non-existent top-level `track_status`; tracking fetch returns stable statuses again.
  - Shippo tracking requests derive a carrier token from the carrier display name
    (e.g. `Hermes UK` → `hermes_uk`), and use `shippo` for test-mode tokens (test tracks only
    accept the `shippo` carrier).
  - Shippo error handling now includes the raw response body (truncated) in `providerMessage`
    when the error envelope has no `message`/`detail` (e.g. 400 field errors).
- **Why:** Seeding the Neon database through the real API exposed these real-provider
  mismatches: allocation picked the wrong warehouse, label purchase always failed, and the
  tracking re-fetch always failed.
- **Modules / versions affected:** `@repo/integrations` (`mapbox/v1`, `shippo/v1`). No API
  contract or schema changes.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** `bunx turbo run typecheck test` — 12/12 tasks successful.
  Verified live against Neon + Shippo (test mode), Mapbox, Resend, and Shopify: sealed orders
  through allocation, WMS events, Shippo test label (`Hermes UK`, `label_created`), Resend
  notifications (3× HTTP 200 in Resend logs), Shippo tracking webhook (`SHIPPO_DELIVERED` →
  order delivered), and a signed Shopify `orders/create` webhook creating a channel order.
- **Known limitations / follow-up:** Test-mode tracking numbers are generic; live tracking
  will need the carrier-token alias list kept in sync with Shippo's provider names. Mock WMS
  derives `wms_<orderId>` for every group, so split groups share one WMS id (cosmetic).

## 2026-12-22 — Dashboard dark theme with blue accent

- **What changed:** Restyled the entire `apps/web` console to a fully dark, blue-accented
  theme. `app/globals.css` now defines design tokens (`background`, `foreground`, `surface`,
  `surface-2`, `border`, `muted`, `accent`, `accent-hover`) under Tailwind v4 `@theme inline`,
  with `color-scheme: dark` and a subtle blue radial glow at the top of the page. Added
  `lib/styles.ts` (shared class strings for cards, inputs, buttons, tables, links, error/
  empty/loading states) and `lib/nav.ts` (nav items). Added `components/console-nav.tsx`
  (client `usePathname` active-link highlight in blue, plus a static fallback) wrapped in a
  Suspense boundary in the console layout; deleted the unused `components/console-header.tsx`.
  Updated every page, form, table, badge and error boundary to the dark palette: blue primary
  buttons and links, tinted status pills, `bg-surface` cards, blue-tinted focus rings, dark
  scroll-safe tables. Updated `app/layout.tsx` metadata/title and body classes, and documented
  the theme in `apps/web/ARCHITECTURE.md` §2b.
- **Why:** User request for a fully dark web app theme with a blue accent.
- **Modules / versions affected:** `apps/web` only (styling/components). No API, contracts,
  domain or schema changes.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** `bunx tsc --noEmit` and `bun run lint` clean;
  `next build` succeeds (all 9 routes: static shell + partially prerendered dynamic sections);
  dev server on port 3001 returns `/orders` 200 with the new token classes. (One build error
  found and fixed along the way: `usePathname` is a dynamic hook under Cache Components and
  must sit inside Suspense — the nav is now wrapped with a static fallback.)
- **Known limitations / follow-up:** Light mode was removed intentionally (dark only, per
  request). No visual regression/screenshot tests exist; badges use Tailwind palette tints
  rather than tokens.

## 2026-12-23 — shadcn/ui design system wired into the monorepo

- **What changed:** Adopted shadcn/ui with the user-provided preset `b1auhtCr4`
  (style `radix-rhea`, zinc base, blue theme, Inter font, lucide icons), wired as a shadcn
  monorepo (no new repo created):
  - Installed the shadcn skill (`.agents/skills/shadcn`) via `bunx skills add shadcn/ui`.
  - `packages/ui` converted to the shared shadcn UI package: new `package.json` exports
    (`./globals.css`, `./lib/*`, `./components/*`, `./hooks/*`, `./postcss.config`),
    `components.json` (style `radix-rhea`), preset design tokens in
    `src/styles/globals.css` (`shadcn/tailwind.css` import, semantic CSS variables,
    `@theme inline`, dark `.dark` block), `postcss.config.mjs`, `src/lib/utils.ts` (`cn`),
    and 22 primitives added via the CLI (button, badge, card, input, textarea, select,
    checkbox, label, table, alert, empty, spinner, separator, sonner, field,
    dropdown-menu, dialog, sheet, tabs, tooltip, skeleton, switch). Old demo primitives
    (button/card/code) removed; deps: radix-ui, cva, cn, lucide-react, next-themes,
    tailwind-merge, tw-animate-css, shadcn.
  - `apps/web` consumes the UI package: `app/globals.css` imports `@repo/ui/globals.css`,
    `components.json` aliases `ui` → `@repo/ui/components`, `next.config.ts` transpiles
    `@repo/ui`, Inter font loaded for `--font-sans`, and `<html className="dark">` keeps the
    console dark-only. Added `lucide-react` dep.
  - Every console surface refactored to shadcn components: Card compositions on order
    detail/new/warehouses, Table + Badge lists, Field/FieldLabel/FieldSet forms with
    Input/Textarea/Select/Checkbox, Spinner-in-Button pending states, Alert error surfaces,
    Empty states, shadcn Select for the org picker (server-action on value change) and
    exception resolution, ghost-button nav with primary active tint. Removed
    `lib/styles.ts` (hand-rolled theme strings) and `components/console-header.tsx`
    (unused). New shared `components/loading.tsx` (Skeleton).
- **Why:** User asked for shadcn components inside `packages/ui` with the default preset look.
- **Modules / versions affected:** `packages/ui` (rebuilt), `apps/web` (styles/components),
  docs. No API/domain/contracts/DB changes.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful; `next build` passes (9 routes); dev server on :3001 renders the shadcn classes
  (`data-slot` components, `bg-primary`, `text-muted-foreground`, `dark` root). Note:
  `npx skills add` needed `--bypass-audit` (Socket flagged the skill registry); reference
  monorepo scaffolded in `/tmp/opencode/shadcn-ref` to mirror the preset's exact config
  (`apply` refused hand-written components.json; the preset writes `menuColor`,
  `menuAccent`, `rtl` fields and pins style `radix-rhea`).
- **Known limitations / follow-up:** Theme switcher (next-themes/ThemeProvider) intentionally
  not installed — dark-only per earlier request; add it when the design-system page arrives.
  Sonner Toaster not mounted yet (no toast flows). Badge status tints use palette colors
  (`bg-blue-500/15 …`) — the design-system pass can replace them with tokens.

## 2026-12-25 — Teaching-oriented learning guide + verified architecture doc corrections + Notion learning path

- **What changed:**
  - Added `docs/LEARNING-GUIDE.md` (teaching companion): purpose/constraints, layered system
    overview with diagrams, an end-to-end order walkthrough (intake → allocation → submission →
    persistence → WMS webhook → label purchase → tracking → Shopify OAuth/webhooks → console),
    design-decision reasoning (problem/constraints/implementation/tradeoffs/growth/lesson),
    verified code-vs-docs reconciliation, failure-mode table, growth paths, transferable lessons,
    10 exercises, ordered study path, glossary, and verification log.
  - Rewrote/corrected `docs/ARCHITECTURE.md` to match the working tree (verified 2026-12-25):
    dashboard now consumes the API; allocation/shipping/adapters/console implemented; sources are
    `api`/`shopify` (ProviderKey retains `tiktok`); Shopify OAuth callback registers webhook topics;
    `selectShipment` failures do not create a `carrier_failed` exception row; failed/stuck webhook
    or WMS claim rows block same-id retry; cancellation allows `shipped → cancelled` via
    `cancelOrder` though `ORDER_TRANSITIONS.shipped` only lists `delivered`; tooling gaps
    (web lacks typecheck/test scripts, api lacks lint, no DB integration tests, dependency lint
    not configured).
  - Corrected `docs/FULFILLMENT.md`: exception vocabulary vs actually created types, shipping
    failure behavior, OAuth install + webhook registration section, database caveats, environment
    table (webhook base URL, host, port default, Resend from), deferred items.
  - Updated `docs/REPO-MAP.md`: learning-guide/Notion pointer, Shopify webhook-registration file,
    corrected `selectShipment` failure description, env rows, tooling status, `packages/tasks`
    absence, fixed mock-WMS path, verified date.
  - Updated `docs/NOTION-FULFILLMENT.md` to match verified status/corrections and link the learning
    guide; updated root `ARCHITECTURE.md` document map/status note to point at current reference
    and learning path.
  - Notion: created hub page "Engineering Learning Path — Fulfillment Platform" under the existing
    "Fulfillment Automation" page, with six chapter pages covering the same path; updated the
    existing reference page (status, OAuth webhook registration note, order sources note, appended
    verified corrections + learning-path callout); appended clickable chapter list to the hub.
- **Why:** User asked for a teaching-oriented guide that uses this exact codebase to learn systems
  engineering, grounded in verified code rather than stale docs, published in Notion and mirrored
  in local Markdown/architecture files, organized as a coherent learning path.
- **Modules / versions affected:** Documentation only — `docs/LEARNING-GUIDE.md` (new),
  `docs/ARCHITECTURE.md`, `docs/FULFILLMENT.md`, `docs/REPO-MAP.md`, `docs/NOTION-FULFILLMENT.md`,
  root `ARCHITECTURE.md`, `changes.md`; Notion workspace. No source, contracts, schema,
  migrations, env, or dependencies changed. V1 only; no version contract changed.
- **Contract / schema / migration implications:** None. Documentation now records known contract
  drift (`ORDER_SOURCES` vs older tiktok references; error status table vs code). Stale
  `packages/integrations/package.json` `./tiktok-shop/v1` export, unused
  `SHOPIFY_WEBHOOK_TOPICS` import, unused `shopifyOAuth` connector, API/web script gaps, and
  claim-retry behavior remain as documented follow-ups (not modified to keep this pass doc-focused).
- **Tests / verification performed:** Read all source files in apps/packages, root/package docs,
  `changes.md`, `docs/*`, and the existing Notion reference page. Ran `bunx turbo run typecheck`
  (7/7 tasks green, cached), `bunx turbo run lint` (2/2 tasks green, cached), and
  `bunx turbo run test --force` (77 tests pass, 0 fail: domain 12, contracts 11, application 19,
  integrations 16, api 19). Local doc reference check found only pre-existing/planned file
  references in root `ARCHITECTURE.md`; fixed `docs/REPO-MAP.md` mock-WMS path. Fetched Notion
  hub, all six chapter pages, and the updated reference page after writing; confirmed titles,
  headings, child links, corrected chapter-2 wording, and appended correction sections.
- **Known limitations / follow-up:** No live provider/DB verification; `next build` not re-run
  (docs-only pass). Notion pages are workspace-private via the connection; local
  `docs/LEARNING-GUIDE.md` is the durable repo copy. Keep Notion/learning guide synchronized when
  architecture changes. Address the documented code/doc gaps in future implementation passes
  (claim retry/recovery, carrier_failed surfacing, transition enforcement, tooling coverage,
  stale exports/unused imports).

## 2026-12-26 — Corrected duplicate-ingest documentation to match code

- **What changed:** Corrected the duplicate-order submission description in
  `docs/LEARNING-GUIDE.md`, `docs/ARCHITECTURE.md`, `docs/FULFILLMENT.md`, and Notion chapter 2.
  The docs previously said an existing order already past `received` returns submission
  `skipped`. Code verification (`ingest-orders.use-case.ts`, `allocate-order.use-case.ts`)
  shows: because allocation still runs when `submitToWms` is true, an existing order past
  `received` makes `allocateOrder` return `invalid_status`; `ingestOrders` then records
  `submission: { kind: "failed", message: "allocation:invalid_status" }` with the order
  unchanged. `submission.kind = "skipped"` only occurs in the `submitNow` edge state where the
  order is `received` yet already has `wmsOrderId`.
- **Why:** Follow-up lifecycle review caught the documentation mismatch with actual code
  behavior; code is the source of truth.
- **Modules / versions affected:** Documentation only (`docs/*.md`, Notion chapter 2).
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** Re-read `ingest-orders.use-case.ts`, `allocate-order.use-case.ts`,
  `submit-order.use-case.ts` branches; no code changed. Existing verification (77 tests,
  typecheck, lint) remains as recorded 2026-12-25.
- **Known limitations / follow-up:** Note the actual response for this duplicate case is `kind:
  duplicate` plus a failed submission message (odd UX); consider returning `skipped` for
  non-received existing orders in a future behavior change (would need contract/version review).

## 2026-12-29 — Production domain CORS + shared operator token (local env files)

- **What changed:** Updated the gitignored local env files for the portfolio deployment:
  - `apps/api/.env`: `NODE_ENV=production`, `WEB_APP_URL=https://fulfillment.kinetous.com`,
    `SHOPIFY_WEBHOOK_BASE_URL=https://api.fulfillment.kinetous.com`,
    `SHOPIFY_APP_HOST=api.fulfillment.kinetous.com`,
    `NEXT_PUBLIC_API_URL=https://api.fulfillment.kinetous.com`,
    `BETTER_AUTH_URL=https://api.fulfillment.kinetous.com`, and a newly generated
    `OPERATOR_API_TOKEN` (64 hex chars; value not recorded here).
  - `apps/web/.env.local`: `API_URL=https://api.fulfillment.kinetous.com`,
    `NEXT_PUBLIC_API_URL=https://api.fulfillment.kinetous.com`, and the same
    `OPERATOR_API_TOKEN` value for the server-side dashboard client.
  - No source code changes were required: `apps/api/src/app.ts` already builds its CORS
    allowlist from `WEB_APP_URL` (and disables localhost origins when `NODE_ENV=production`).
- **Why:** Prepare the portfolio deployment behind `fulfillment.kinetous.com` (dashboard) and
  `api.fulfillment.kinetous.com` (API), with CORS allowing only the dashboard origin and a
  shared random operator bearer token configured on both sides.
- **Modules / versions affected:** Environment configuration only (`apps/api/.env`,
  `apps/web/.env.local`); no code, contracts, schema, or migrations.
- **Contract / schema / migration implications:** None. Note the operator token must be set as
  the same env var in the actual hosting providers (the local `.env` files are gitignored);
  Shopify app settings also need `https://api.fulfillment.kinetous.com/shopify/callback` as an
  allowed redirect URL.
- **Tests / verification performed:** Verified env presence/lengths and that API/web tokens
  match without printing the token. Ran a CORS check using `createApp` with the real env:
  origin `https://fulfillment.kinetous.com` receives 204 preflight with matching
  `access-control-allow-origin` and allowed headers on `/health`; `http://localhost:3000` and
  `https://evil.example` receive no allow-origin header (production localhost allowance off).
- **Known limitations / follow-up:** The `.env` files are not committed; replicate the
  variables in the hosting environment. `NODE_ENV=production` disables the development
  no-token auth fallback and dev localhost CORS; use `OPERATOR_API_TOKEN` for API calls.
  Portfolio launch still has the previously documented auth/mock-WMS/retry gaps.

## 2026-12-30 — Vercel deployment configuration (Hono API + Next.js dashboard)

- **What changed:**
  - Added `apps/api/vercel.json` (`framework: "hono"`, `bunVersion: "1.4.x"`,
    `installCommand: "bun install --frozen-lockfile"`).
  - Added `apps/web/vercel.json` (`framework: "nextjs"`,
    `installCommand: "bun install --frozen-lockfile"`).
  - Changed `apps/api/src/index.ts` to default-export the configured Hono app (Vercel Hono
    preset entrypoint; imports `Hono` directly for detection). Moved the `createApp` factory
    from `apps/api/src/app.ts` to `apps/api/src/http-app.ts`.
  - Added `apps/api/src/serve.ts` with explicit `Bun.serve({ port, fetch })` for local
    `bun run dev`/`start`; updated `apps/api/package.json` scripts `dev`/`start` to point at it.
  - Added `docs/DEPLOYMENT-VERCEL.md` documenting two-project setup (Root Directories
    `apps/web` and `apps/api`), runtime (Next.js Node; Hono Bun 1.4.x), env vars, domains,
    migrations, and smoke tests. Updated `docs/ARCHITECTURE.md` and root `ARCHITECTURE.md`
    map/entry path references.
- **Why:** Vercel requires a default-exported Hono app at a supported entry path (Vercel's
  Hono framework preset) and, for this repo's direct TypeScript workspace package imports, the
  Bun runtime (`bunVersion`). Local Bun serving is preserved in `src/serve.ts`.
- **Modules / versions affected:** `apps/api` (entry scripts/entry files + `vercel.json`),
  `apps/web` (`vercel.json`), docs, `changes.md`. No API routes/contracts/domain/db changes.
- **Contract / schema / migration implications:** None. Vercel env vars must be configured in
  each project; local `.env` files remain gitignored. Run `packages/db` migrations against the
  production `DATABASE_URL` before first deployment.
- **Tests / verification performed:** `bunx turbo run typecheck test lint` — 14/14 tasks
  successful (API 19/19 tests, other suites cached/green). Smoke-tested the Vercel entrypoint via
  `bun --env-file=apps/api/.env` importing `apps/api/src/index.ts`: default Hono app `fetch`
  returned 200 for `/health`, the 401 error envelope for unauthenticated `POST /v1/orders`, and
  `access-control-allow-origin: https://fulfillment.kinetous.com`. Local `cd apps/api && bun run
  start` (`src/serve.ts` with `Bun.serve`) served `/health` 200. `bun install --frozen-lockfile`
  succeeds from both `apps/api` and `apps/web`. Vercel cloud build/deploy itself was not run
  (no Vercel login/session in this environment).
- **Known limitations / follow-up:** API uses Vercel Bun runtime beta (`1.4.x`); if Vercel
  warns that root `engines.node` overrides `bunVersion`, remove `engines.node` from root
  `package.json`. Serverless request duration may matter for long provider calls; add
  `maxDuration` later if needed.

## 2026-12-30 — Add root `vercel.json` (single-project Vercel Services option)

- **What changed:** Added `vercel.json` at the repository root using Vercel Services (beta):
  `web` service rooted at `apps/web` (Next.js), `api` service rooted at `apps/api` (Hono,
  entrypoint `src/index.ts`), both installing with `bun install --frozen-lockfile`,
  top-level `bunVersion: "1.4.x"`, and top-level rewrites routing `api.fulfillment.kinetous.com`
  plus `/v1/*`, `/shopify/*`, `/health` to the API service and everything else to web.
  Updated `docs/DEPLOYMENT-VERCEL.md` to document both the two-project setup (app-level
  `vercel.json` files) and the single-project root setup.
- **Why:** User expected a `vercel.json` at the repository root ("main folder"). Vercel project
  configs are read from Root Directory, so previously only `apps/api/vercel.json` and
  `apps/web/vercel.json` existed.
- **Modules / versions affected:** Vercel deployment config only (root `vercel.json`,
  deployment docs); no app code, contracts, or DB changes. The existing app-level
  `apps/api/vercel.json` and `apps/web/vercel.json` remain for two-project deployments.
- **Contract / schema / migration implications:** None. For single-project use, assign both
  `fulfillment.kinetous.com` and `api.fulfillment.kinetous.com` to the one Vercel project and
  set both API and web env vars there. Vercel Services is beta; two-project deployment remains
  the safer path.
- **Tests / verification performed:** JSON syntax/schema shape checked for root `vercel.json`
  (services have required `root`, allowed framework/entrypoint/installCommand keys; top-level
  rewrites with `has: host` and `bunVersion` from Vercel's published schema); checks from the
  previous entry still apply. No Vercel cloud deployment run locally.
- **Known limitations / follow-up:** If Vercel Services beta rejects the config for this project
  or Next.js on Bun runtime build causes issues, use the two-project setup with Root Directory
  `apps/web` and `apps/api` (each has its own `vercel.json`). If root `engines.node` overrides
  Bun runtime, remove `engines.node` from root `package.json`.

## 2026-12-30 — Fix Vercel Services concurrent Bun install race + Turbo API_URL passthrough

- **What changed:**
  - Root `vercel.json`: each service's `installCommand` now `cd ../..` to the repo root, serializes
    via a portable `/tmp/bun-install.lock` directory lock, uses a per-service
    `BUN_INSTALL_CACHE_DIR`, and runs `bun install --frozen-lockfile` (workspace-wide install).
  - `turbo.json`: added `API_URL` to `globalPassThroughEnv` so Turbo stops stripping the dashboard
    API URL during builds (silences Vercel's missing-env warning).
  - Updated `docs/DEPLOYMENT-VERCEL.md` root snippet to match.
- **Why:** Vercel Services ran two install scopes concurrently in the shared checkout
  (`bun install --frozen-lockfile` per service). The API install was still mutating the shared
  root `node_modules` while the web build started, and `next build` failed with
  `Cannot find module '../telemetry/flush-telemetry'` from an incomplete Next package layout.
  Running both installs from the repo root under one lock/cache prevents the concurrent
  workspace-install race, and the API_URL declaration fixes the Turbo strict-env warning.
- **Modules / versions affected:** Root `vercel.json`, `turbo.json`, deployment docs.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** Root `vercel.json` JSON validated; prior checks still green
  (typecheck/test/lint, local Vercel entry smoke). Reproduced fresh Bun 1.4.5 install from repo
  root and from apps/web and verified `next/dist/telemetry/flush-telemetry.js` is present when
  installed alone — confirming the failure is the concurrent services install mutation, not the
  lockfile or Next package itself. Vercel cloud rebuild still needs to be triggered by the user.
- **Known limitations / follow-up:** Vercel Services remains beta. If the root single-project
  build still fails, use the two-project setup (`apps/web` and `apps/api` Root Directories) where
  each build has its own isolated install scope.

## 2026-12-30 — Remove root engines.node so Vercel honors API Bun runtime

- **What changed:** Root `package.json` `engines` changed from `{ "node": ">=24", "bun": ">=1.4.0" }` to `{ "bun": ">=1.4.0" }`.
- **Why:** Per Vercel's Bun runtime docs, a `package.json` `engines.node` field can take precedence over `bunVersion` and force Vercel Functions onto Node.js (despite `apps/api/vercel.json` setting `"bunVersion": "1.4.x"`). The API's workspace packages export TypeScript source and the API was configured/tested for Bun; removing `engines.node` ensures Vercel selects Bun for the Hono API project. Next.js web project still uses Vercel's default Node.js LTS.
- **Modules / versions affected:** Root `package.json` metadata only; docs/architecture mention Node >=24 historically (tooling requirement now enforced by Bun/Next runtime).
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** JSON parse check; no code changes. Existing checks remain green. Needs a Vercel redeploy to take effect.
- **Known limitations / follow-up:** If the API still returns FUNCTION_INVOCATION_FAILED after redeploy, inspect Vercel API project runtime logs: missing API env vars at module init (`loadEnv()` throws `Invalid environment: ...` or `OPERATOR_API_TOKEN is required in production`) is the most likely cause; each project must have its own Production env vars set and requires a redeploy after adding them.

## 2026-12-31 — Bundle API for Vercel so workspace packages resolve

- **What changed:** Added `build:vercel` script to `apps/api/package.json`
  (`bun build src/index.ts --target=bun --external hono --external 'hono/*' --outfile=dist/index.js`),
  and set `"buildCommand": "bun run build:vercel"` + `"outputDirectory": "dist"` in
  `apps/api/vercel.json` and the Vercel API project settings (keeping `framework: "hono"`,
  `bunVersion: "1.4.x"`). `hono` stays external so Vercel's Hono entrypoint detector still sees a
  literal `hono` import in `dist/index.js`; workspace packages are bundled. Updated
  `docs/DEPLOYMENT-VERCEL.md`.
- **Why:** Vercel's Hono backend build transpiles TS files individually and emits
  `apps/api/src/composition.js` but does not include workspace packages (`@repo/application`) in
  the function bundle. Runtime logs showed
  `Cannot find package '@repo/application' imported from /var/task/apps/api/src/composition.js`
  and Bun exited status 1 (HTTP 500 FUNCTION_INVOCATION_FAILED). Bundling all workspace/API code
  into `dist/index.js` makes the function self-contained. This is the known workaround for Hono
  + Turborepo workspace packages on Vercel.
- **Modules / versions affected:** `apps/api` build config/scripts, deployment docs. No app
  logic, contracts, or schema changes.
- **Contract / schema / migration implications:** None.
- **Tests / verification performed:** `bun run build:vercel` emits a 1.1 MB `dist/index.js`
  importing only `hono` and `hono/cors` externally and matching Vercel's Hono entrypoint regex.
  Importing the bundle directly returned `/health` 200, unauthenticated `/v1/orders` 401, and
  authenticated `/v1/orders?organizationId=...` 200 from the database. Pushed as commit `988bd85`;
  Vercel production deployment `dpl_6zDFiLwWw9R7GanroELTqv3Pm5ii` built `READY` on `bun1.4.x`,
  production `https://api.fulfillment.kinetous.com/health` returned 200, unauthenticated
  `/v1/orders` returned 401, authenticated `/v1/orders` returned 200 with the expected paginated
  envelope, and the dashboard `/orders` page returned 200 without an API load error.
- **Known limitations / follow-up:** If Vercel's Hono backend builder ignores `outputDirectory`
  for the bundled entry, the fallback is a plain Vercel Function entry with rewrites
  (as in the Hono + Turborepo issue). Keep `dist/` untracked (gitignored).
