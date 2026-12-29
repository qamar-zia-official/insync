# apps/web — ARCHITECTURE

The operations dashboard. Next.js 16 (App Router), React 19, Tailwind v4. **Presentation of
persisted state only.** Read root `AGENTS.md`, `ARCHITECTURE.md`, `CONVENTIONS.md`, and
`apps/web/AGENTS.md` first.

## 0. Verified Next.js 16 rules (confirmed against `node_modules/next/dist/docs/`)

| Topic | Confirmed rule (doc path) | Status |
| --- | --- | --- |
| Server Actions | `'use server'` modules; single-roundtrip mutation + `revalidatePath` re-render; CSRF via Origin check; every action treated as untrusted | `02-guides/server-actions.md` ✔ |
| Cache Components (`cacheComponents: true` in `next.config.ts`) | Segment configs `dynamic`/`revalidate`/`fetchCache` are gone. Runtime data must sit inside `<Suspense>` and become request-time via a dynamic API or `await connection()` (`next/server`); static shells prerender at build | `02-guides/migrating-to-cache-components.md`, `03-api-reference/04-functions/connection.md` ✔ |
| Typed route props | `PageProps<"/path">`/`LayoutProps` are generated types that only know built routes; until a build regenerates them, pages use explicit `{ params: Promise<…> }` / `{ searchParams: Promise<…> }` props — both are Promises in 16 | verified by build ✔ |
| Partial prerendering (`partialPrefetching: true`) | Console routes build as `◐` — static shell + server-streamed dynamic content | build output ✔ |
| `next build` at collect-page-data time | Module-eval side effects (top-level throws) and fetches break the build; runtime work must be behind `connection()`/Suspense | verified by build ✔ |
| Tailwind v4 | `@tailwindcss/turbopack` loader in `next.config.ts`; single `@import "tailwindcss"` in `globals.css` | ✔ |

## 1. Pattern (as implemented)

**Versioned feature folders + thin routes + a server-side API client.** Pages in `app/` are thin
shells that mount async data components from `features/v1/<feature>/`. Data fetching and writes
happen **on the server**: the dashboard's server client calls the Hono API with the
server-only `OPERATOR_API_TOKEN`, so the shared secret never reaches the browser.

Why this deviates from the originally planned browser-direct model (cookies with
`credentials: "include"`): the API has **no cookie/session auth yet** — it authorizes with a
bearer `OPERATOR_API_TOKEN`, which must never ship to the browser. When Better Auth (or any
cookie session) lands on the API, the client in `lib/api-client.ts` can move back to the
browser with `credentials: "include"`; feature call-sites stay identical. This is the
documented revisit path.

## 2. Layout

```
apps/web/
  app/
    layout.tsx                      # root shell (fonts, globals.css)
    page.tsx                        # redirects to /orders
    (console)/
      layout.tsx                    # console shell: nav + Suspense-wrapped org picker
      actions/
        select-organization.ts      # server action: sets the org cookie + revalidates
      error.tsx                     # console error boundary
      orders/page.tsx               # list (Suspense) + status filters
      orders/new/page.tsx           # intake form (Suspense)
      orders/[orderId]/page.tsx     # detail (Suspense) + action buttons
      exceptions/page.tsx           # queue (Suspense) + resolve forms
      warehouses/page.tsx           # list + create form (Suspense)
  features/
    v1/
      orders/
        api/orders.server.ts        # list/get/ingest/allocate/submit/cancel — one fn per endpoint
        actions.ts                  # 'use server': ingest/allocate/submit/cancel
        components/
          orders-table.tsx          # server-safe table + status badges
          order-action-button.tsx   # client: useActionState action buttons
          new-order-form.tsx        # client: intake form
      exceptions/
        api/exceptions.server.ts    # list/resolve
        actions.ts                  # 'use server': resolve
        components/
          exceptions-queue.tsx      # server-safe queue
          resolve-exception-form.tsx# client: resolve form
      warehouses/
        api/warehouses.server.ts    # list/create
        actions.ts                  # 'use server': create
        components/
          warehouses-table.tsx      # server-safe table
          create-warehouse-form.tsx # client: create form
      organizations/
        api/organizations.server.ts # list (used by the org picker)
  components/
    console-header.tsx              # (reserved) shell header pieces
    org-picker.tsx                  # client select that submits the org server action
  lib/
    api-client.ts                   # server-only fetch wrapper: base URL, bearer token,
                                    # contract-schema response parsing, ApiError mapping
    api-error.ts                    # ApiError (code/status/message/requestId) + envelope parse
    action-state.ts                 # ActionState union for useActionState forms
    format.ts                       # money (from cents) and date formatting
    organization.ts                 # org list + cookie-resolved current organization
```

## 2b. UI system — shadcn/ui (radix-rhea preset)

The dashboard is built on **shadcn/ui** with the `b1auhtCr4` preset (style `radix-rhea`, zinc
base color, blue theme, Inter, lucide icons), wired as a **monorepo UI package**:

- `packages/ui` (`@repo/ui`) owns the design tokens and all primitives: `components.json`
  (style `radix-rhea`), `src/styles/globals.css` (preset CSS variables, dark `.dark` block,
  Tailwind v4 `@theme inline`), and `src/components/*` (button, card, badge, table, input,
  select, textarea, checkbox, label, field, alert, empty, spinner, separator, sonner,
  dropdown-menu, dialog, sheet, tabs, tooltip, skeleton, switch — added via the shadcn CLI).
- `apps/web` consumes it: `app/globals.css` is just `@import "@repo/ui/globals.css"`;
  `components.json` aliases `ui` → `@repo/ui/components`; `next.config.ts` transpiles
  `@repo/ui`; new primitives are added with `bunx --bun shadcn@latest add <name> --cwd packages/ui`.
- The console is **dark-only**: `<html className="dark">` in the root layout (no
  ThemeProvider/next-themes switcher until a design system page asks for one).
- Forms follow the shadcn rules: `FieldGroup`/`Field`/`FieldLabel` (+ `FieldSet`/`FieldLegend`
  for the address group), `Spinner` inside pending `Button`s, `Empty` for empty states,
  `Alert` for error surfaces, `Badge` for statuses, `Table` for tables. `cn()` comes from
  `@repo/ui/lib/utils`; `className` is for layout only — component colors/typography stay
  untouched (status pill tints pass small color classNames on `Badge`).
- `lib/styles.ts` (hand-rolled shared class strings) was removed; `lib/nav.ts` remains.

## 3. Data flow

```
Page shell (static, prerendered)
  └─ <Suspense>
       async section component          ── await connection() → request-time only
             │  resolveCurrentOrganization()   (org cookie → org list)
             │  feature *.server.ts  ─►  lib/api-client.ts ─► fetch(API, bearer token)
             ▼
       response parsed with contracts/v1 schema → rendered directly (no client state)
```

Mutation:

```
<form action={serverAction}>  (client component + useActionState)
  → 'use server' action (features/v1/*/actions.ts)
      validates FormData minimally → calls the API via *.server.ts
      → revalidatePath(...) → returns ActionState { status: success|error, message }
```

Rules preserved from the original design: display values come from the response; no business
rule is computed in a component (status meaning/transitions come from `@repo/domain`); a schema
mismatch on an API response is an error shown to the operator, never silently tolerated.

## 4. The server API client pattern

```ts
// features/v1/orders/api/orders.server.ts
import { ListOrdersResponseSchema, type OrderListQuery } from "@repo/contracts";
import { apiGet, apiPost } from "../../../lib/api-client";

export function listOrders(query: OrderListQuery) {
  return apiGet("/v1/orders", ListOrdersResponseSchema, { … });
}
```

- `import "server-only"` guards the client and every `*.server.ts`; one function per endpoint,
  named like the use case.
- `apiGet`/`apiPost` build the URL from `API_URL` (falls back to `NEXT_PUBLIC_API_URL`), attach
  `Authorization: Bearer $OPERATOR_API_TOKEN` when the token exists, send `cache: "no-store"`,
  parse the success body with the contract response schema, and convert non-2xx envelopes to
  `ApiError { code, status, message, requestId }`. Network failures become
  `ApiError { code: "network" }`.
- Actions render API `publicMessage`s to the operator (the API guarantees they are
  client-safe) plus the stable error code and request id.

## 5. The action pattern

```ts
// features/v1/orders/actions.ts
"use server";
export async function allocateOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    const outcome = await allocateOrder(orderId, { organizationId });
    revalidatePath("/orders");
    revalidatePath(`/orders/${orderId}`);
    return successState(`Allocated into ${outcome.data.groups} group(s).`);
  } catch (error) {
    return errorState(messageFor(error));   // never throws to the UI
  }
}
```

Rules: first parameter is the previous state (React 19 `useActionState`), second is `FormData`;
never throws; success returns persisted data from the response; `revalidatePath` keeps the UI
honest (the console shows server state, not optimistic patches). Server actions are untrusted
entry points — the API still authorizes and validates everything.

`ActionState` (lib/action-state.ts): `{ status: "idle" } | { status: "success", message } |
{ status: "error", message }`.

## 6. Rendering persisted state honestly

- Order/shipment states render exactly what the API returned; badges map 1:1 over the domain
  status unions (`ORDER_STATUSES`, `SHIPMENT_STATUSES`, exception types), so a new state is a
  compile error until styled.
- "Delivered" appears only when the order/shipment response says so; the shipment panel shows
  "no shipment yet — a label is purchased when the WMS reports the order as packed" otherwise.
- Loading (Suspense fallback), empty, error (with API code + request id), and no-organization
  are four distinct states in every view.

## 7. Authentication today and later

- **Now:** the console relies on the server-side bearer token. The web app itself has no
  login — anyone who can reach it uses the operator's credentials. This is acceptable for a
  single-operator deployment only; do not expose the dashboard publicly without adding auth.
- **Planned:** Better Auth on the API + `lib/auth-client.ts`, cookie sessions, per-organization
  membership; the org cookie (`fulfillment_console_org`) is a UI convenience, never an
  authorization input.

## 8. Dashboard versioning

`features/v1/` consumes API v1 contracts only. A dashboard version that needs different
contracts or state management gets `features/v2/` mounted under its own routes; shared
`lib/` helpers may be reused when doing so creates no version coupling.
