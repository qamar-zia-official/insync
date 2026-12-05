import type { ChannelScope } from "@repo/domain";
import { and, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { channels } from "../../schema/schema";

export interface ResolvedChannel {
  readonly id: string;
  readonly organizationId: string;
  readonly provider: string;
  readonly externalId: string;
}

/**
 * Resolve an organization-scoped channel to its internal id. Every inventory
 * repository method funnels through this, so a scope is mandatory by
 * construction and an id alone can never cross a tenant boundary.
 */
export async function resolveChannel(
  db: Database,
  scope: ChannelScope,
): Promise<ResolvedChannel | null> {
  const [row] = await db
    .select({
      id: channels.id,
      organizationId: channels.organizationId,
      provider: channels.provider,
      externalId: channels.externalId,
    })
    .from(channels)
    .where(
      and(
        eq(channels.organizationId, scope.organizationId),
        eq(channels.provider, scope.provider),
        eq(channels.externalId, scope.externalId),
      ),
    )
    .limit(1);

  return row ?? null;
}

export async function requireChannelId(
  db: Database,
  scope: ChannelScope,
): Promise<string | null> {
  const channel = await resolveChannel(db, scope);
  return channel?.id ?? null;
}
