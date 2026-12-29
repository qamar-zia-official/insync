import { Suspense } from "react";
import {
  ConsoleNav,
  ConsoleNavStatic,
} from "../../components/console-nav";
import { OrgPicker } from "../../components/org-picker";
import { connection } from "next/server";
import { resolveCurrentOrganization } from "../../lib/organization";

/**
 * The shell prerenders statically; only the organization picker reads
 * runtime data, so it lives inside its own Suspense boundary.
 */
async function HeaderOrgPicker() {
  await connection();
  const { organizations, current } = await resolveCurrentOrganization();
  return (
    <OrgPicker
      currentOrgId={current?.id ?? null}
      organizations={organizations.map((org) => ({ id: org.id, name: org.name }))}
    />
  );
}

export default function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
              <span className="inline-block size-2 rounded-full bg-accent shadow-[0_0_12px_var(--accent)]" />
              Kinetous Fulfillment
            </span>
            <Suspense fallback={<ConsoleNavStatic />}>
              <ConsoleNav />
            </Suspense>
          </div>
          <Suspense fallback={<span className="text-xs text-muted">…</span>}>
            <HeaderOrgPicker />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
