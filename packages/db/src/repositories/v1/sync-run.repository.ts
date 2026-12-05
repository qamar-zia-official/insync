import type { ChannelScope, SyncRunRecord } from "@repo/domain";
import { AppError } from "@repo/domain";
import type {
  FinishSyncRunInput,
  StartSyncRunInput,
  SyncRunPage,
  SyncRunRepository,
} from "@repo/application/v1";
import { and, desc, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { inventorySyncRuns } from "../../schema/schema";
import { toSyncRunRecord } from "./mappers";
import { requireChannelId } from "./scope";

export function createSyncRunRepository(db: Database): SyncRunRepository {
  return {
    async start(input: StartSyncRunInput): Promise<SyncRunRecord> {
      const channelId = await requireChannelId(db, input.scope);
      if (!channelId) {
        throw new AppError("not_found", {
          context: {
            organizationId: input.scope.organizationId,
            provider: input.scope.provider,
            externalId: input.scope.externalId,
          },
        });
      }
      const [row] = await db
        .insert(inventorySyncRuns)
        .values({
          channelId,
          provider: input.scope.provider,
          trigger: input.trigger,
          status: "running",
          startedAt: new Date(input.startedAt),
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "syncRun.start" },
        });
      }
      return toSyncRunRecord(row);
    },

    async finish(input: FinishSyncRunInput): Promise<SyncRunRecord> {
      const channelId = await requireChannelId(db, input.scope);
      if (!channelId) {
        throw new AppError("not_found", {
          context: {
            organizationId: input.scope.organizationId,
            provider: input.scope.provider,
            externalId: input.scope.externalId,
          },
        });
      }
      const [row] = await db
        .update(inventorySyncRuns)
        .set({
          status: input.status,
          products: input.counts.products,
          variants: input.counts.variants,
          locations: input.counts.locations,
          levels: input.counts.levels,
          error: input.error,
          finishedAt: new Date(input.finishedAt),
        })
        .where(
          and(
            eq(inventorySyncRuns.id, input.runId),
            eq(inventorySyncRuns.channelId, channelId),
          ),
        )
        .returning();
      if (!row) {
        throw new AppError("not_found", {
          context: { runId: input.runId },
        });
      }
      return toSyncRunRecord(row);
    },

    async list(
      scope: ChannelScope,
      page: { readonly limit: number; readonly offset: number },
    ): Promise<SyncRunPage> {
      const channelId = await requireChannelId(db, scope);
      if (!channelId) return { items: [], nextOffset: null };
      const rows = await db
        .select()
        .from(inventorySyncRuns)
        .where(eq(inventorySyncRuns.channelId, channelId))
        .orderBy(desc(inventorySyncRuns.startedAt))
        .limit(page.limit)
        .offset(page.offset);
      return {
        items: rows.map(toSyncRunRecord),
        nextOffset:
          rows.length === page.limit ? page.offset + rows.length : null,
      };
    },

    async find(scope: ChannelScope, runId: string): Promise<SyncRunRecord | null> {
      const channelId = await requireChannelId(db, scope);
      if (!channelId) return null;
      const [row] = await db
        .select()
        .from(inventorySyncRuns)
        .where(
          and(
            eq(inventorySyncRuns.id, runId),
            eq(inventorySyncRuns.channelId, channelId),
          ),
        )
        .limit(1);
      return row ? toSyncRunRecord(row) : null;
    },
  };
}
