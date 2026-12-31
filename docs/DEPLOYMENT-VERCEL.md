# Deploying to Vercel

There are two supported configurations:

1. **Recommended — two Vercel projects from the same repository** (independent deploys and
   rollbacks). Each app's `vercel.json` is read from its Root Directory.
2. **Single project imported from the repository root** using Vercel Services (`vercel.json` at
   the repo root, beta). Both custom domains are added to that one project; host/path rewrites
   route requests to the right service.

| Project | Root Directory | Framework | Runtime | Production domain |
| --- | --- | --- | --- | --- |
| Dashboard | `apps/web` | Next.js | Node.js (default) | `fulfillment.kinetous.com` |
| API | `apps/api` | Hono | Bun `1.4.x` (`vercel.json`) | `api.fulfillment.kinetous.com` |

Each app has its own `vercel.json` with `installCommand: "bun install --frozen-lockfile"`
(works from the repo root or the app directory in this Bun workspace). Vercel automatically
detects the root `bun.lock` and runs the install with Bun.

## Option 2 — single project from repo root (root `vercel.json`)

The root `vercel.json` defines two Vercel Services (`web` and `api`) and routes by host/path:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "bunVersion": "1.4.x",
  "services": {
    "web": { "root": "apps/web", "framework": "nextjs", "installCommand": "cd ../.. && while ! mkdir /tmp/bun-install.lock 2>/dev/null; do sleep 1; done; BUN_INSTALL_CACHE_DIR=/tmp/bun-cache-web bun install --frozen-lockfile; status=$?; rmdir /tmp/bun-install.lock 2>/dev/null || true; exit $status" },
    "api": { "root": "apps/api", "framework": "hono", "entrypoint": "src/index.ts", "installCommand": "cd ../.. && while ! mkdir /tmp/bun-install.lock 2>/dev/null; do sleep 1; done; BUN_INSTALL_CACHE_DIR=/tmp/bun-cache-api bun install --frozen-lockfile; status=$?; rmdir /tmp/bun-install.lock 2>/dev/null || true; exit $status" }
  },
  "rewrites": [
    { "source": "/v1/(.*)", "destination": { "service": "api" } },
    { "source": "/shopify/(.*)", "destination": { "service": "api" } },
    { "source": "/health", "destination": { "service": "api" } },
    { "source": "/(.*)", "has": [{ "type": "host", "value": "api.fulfillment.kinetous.com" }], "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ]
}
```

Use this if you create **one** Vercel project with Root Directory `./`:
- Add **both** custom domains to that single project:
  `fulfillment.kinetous.com` and `api.fulfillment.kinetous.com`.
- Add both sets of environment variables (API and web) to that project's Production env.
- `has: host` routes all paths on `api.fulfillment.kinetous.com` to the Hono service; the
  default `.vercel.app` URL routes to web, with API also reachable under `/v1/*`, `/shopify/*`,
  and `/health` for previews/testing.
- Vercel Services is beta; the two-project configuration below remains the safer default.

## API project (`apps/api`)

Configuration (`apps/api/vercel.json`):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "hono",
  "bunVersion": "1.4.x",
  "installCommand": "bun install --frozen-lockfile",
  "buildCommand": "bun run build:vercel",
  "outputDirectory": "dist"
}
```

- `apps/api/src/index.ts` default-exports the Hono app (`createApp(loadEnv(), logger)`).
- Vercel's default Hono preset transpiles TypeScript files individually but does not trace
  workspace package imports (`@repo/application`, etc.) into the function, which fails at runtime
  with `Cannot find package '@repo/application'`. The `build:vercel` script therefore bundles the
  API with `bun build` into a single `dist/index.js` containing all `@repo/*` workspace code:
  `bun build src/index.ts --target=bun --external hono --external 'hono/*' --outfile=dist/index.js`.
  `hono` is intentionally left external because Vercel's Hono preset requires the entry file to
  contain a literal `hono` import; Vercel includes `hono` from `node_modules` normally.
- `apps/api/src/serve.ts` is the local Bun server (`Bun.serve`) used by `bun run dev` and
  `bun run start` in `apps/api/package.json`.
- Set **Root Directory** = `apps/api`, enable **Include source files outside of the Root
  Directory** (workspace packages live at the repo root), and Framework Preset **Hono** (from
  `vercel.json`). The Vercel project also needs **Build Command** = `bun run build:vercel` and
  **Output Directory** = `dist` if auto-detection overrides `vercel.json`; `dist/` is gitignored
  and built on Vercel.
- Vercel Functions run on the **Bun runtime (beta)** because of `bunVersion: "1.4.x"`. This is
  required for direct TypeScript workspace package imports (`@repo/*` export `.ts` source) and
  matches local development.
- Add the production domain `api.fulfillment.kinetous.com` in Project Settings → Domains.

### API environment variables

Copy these from `apps/api/.env` into the Vercel project's Production environment (do not commit
secrets):

| Variable | Notes |
| --- | --- |
| `NODE_ENV` | `production` (Vercel also sets this; keep behavior aligned) |
| `DATABASE_URL` | Neon/Postgres URL; run migrations before first deploy |
| `OPERATOR_API_TOKEN` | Same value as the dashboard project; >= 16 chars |
| `WEB_APP_URL` | `https://fulfillment.kinetous.com` (CORS allowlist + OAuth post-install redirect) |
| `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` / `SHOPIFY_WEBHOOK_SECRET` | Webhook secret = client secret |
| `SHOPIFY_WEBHOOK_BASE_URL` | `https://api.fulfillment.kinetous.com` |
| `SHOPIFY_APP_HOST` | `api.fulfillment.kinetous.com` (optional today) |
| `WMS_WEBHOOK_SECRET` | Required; WMS webhook HMAC secret |
| `WMS_WAREHOUSE_ID` | Optional; default `mock-warehouse` |
| `SHIPPO_API_TOKEN` | Optional; labels/tracking disabled without it |
| `MAPBOX_ACCESS_TOKEN` | Optional; no split allocation without it |
| `RESEND_API_KEY`, `NOTIFY_EMAIL`, `NOTIFY_FROM_EMAIL` | Optional; no-op notifications without them |

`API_PORT` is not needed on Vercel (serverless functions do not listen on a local port).

### Database migrations

Migrations are not run automatically. Before the first API deployment (and whenever migrations
change), run from your machine with the production `DATABASE_URL`:

```bash
cd packages/db
DATABASE_URL='<production DATABASE_URL>' bunx drizzle-kit migrate
```

(Migrations live in `packages/db/drizzle/`.)

## Dashboard project (`apps/web`)

Configuration (`apps/web/vercel.json`):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "installCommand": "bun install --frozen-lockfile"
}
```

- Set **Root Directory** = `apps/web`, Framework Preset = **Next.js**. Default build
  (`next build`) and output (`.next`) are used.
- Add the production domain `fulfillment.kinetous.com`.
- Add these environment variables in Production:

| Variable | Value |
| --- | --- |
| `API_URL` | `https://api.fulfillment.kinetous.com` |
| `OPERATOR_API_TOKEN` | Same value as the API project |
| `NEXT_PUBLIC_API_URL` | `https://api.fulfillment.kinetous.com` (optional/parity) |

The dashboard calls the API from server components/actions using `OPERATOR_API_TOKEN`; the
browser does not need the token.

## Shopify app settings

In the Shopify Dev Dashboard / Partner Dashboard for the app:

- Add the redirect URL: `https://api.fulfillment.kinetous.com/shopify/callback`.
- Webhook subscriptions are registered automatically during OAuth callback at
  `https://api.fulfillment.kinetous.com/v1/webhooks/shopify`
  (from `SHOPIFY_WEBHOOK_BASE_URL`) during `registerShopifyWebhooks`.
- Ensure `SHOPIFY_WEBHOOK_SECRET` equals the app's Client Secret (API secret key).

## Deploy steps (dashboard)

1. Push the repository to GitHub/GitLab/Bitbucket (env files stay gitignored).
2. Create the **API** Vercel project from the repo:
   - Root Directory: `apps/api`
   - Framework Preset: Hono (or leave auto-detected)
   - Add all API environment variables above for Production.
   - Deploy, then add domain `api.fulfillment.kinetous.com`.
3. Create the **Dashboard** Vercel project from the same repo:
   - Root Directory: `apps/web`
   - Framework Preset: Next.js
   - Add `API_URL`, `OPERATOR_API_TOKEN`, `NEXT_PUBLIC_API_URL` for Production.
   - Deploy, then add domain `fulfillment.kinetous.com`.
4. Run database migrations against the production database before using the app.
5. Smoke test:
   - `GET https://api.fulfillment.kinetous.com/health` → `{ data: { status: "ok", ... } }`
   - `POST https://api.fulfillment.kinetous.com/v1/orders` without bearer → `401` envelope
   - Open `https://fulfillment.kinetous.com` → order console loads
   - From the browser origin, CORS preflight allows only `https://fulfillment.kinetous.com`.

## Notes / known Vercel constraints

- The API uses Vercel's **Bun runtime, currently beta**. `bunVersion` must be `1.4.x` or `1.x`.
- The root `package.json` has `engines.node` and `engines.bun`; if Vercel's build log warns that
  Node.js is being used instead of Bun, remove `engines.node` from the root `package.json` (or set
  the project runtime explicitly) so `bunVersion` takes effect.
- Long-running provider calls (OAuth token exchange, allocation with Mapbox/WMS calls) execute
  inside one serverless request. If you hit function timeouts, configure `maxDuration` for the
  Hono function in `apps/api/vercel.json` or move workflows to background tasks later.
- Environment files (`apps/api/.env`, `apps/web/.env.local`) are local only; Vercel projects use
  the dashboard env vars.
