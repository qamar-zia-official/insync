import type {
  ClaimWmsEventInput,
  ClaimWmsEventResult,
  WmsEventRepository,
} from "@repo/application/v1";
import { and, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { wmsEvents } from "../../schema/schema";

export function createWmsEventRepository(db: Database): WmsEventRepository {
  return {
    async claim(input: ClaimWmsEventInput): Promise<ClaimWmsEventResult> {
      const [row] = await db
        .insert(wmsEvents)
        .values({
          organizationId: input.organizationId,
          orderId: input.orderId,
          eventId: input.eventId,
          eventType: input.eventType,
          status: "processing",
          receivedAt: new Date(input.receivedAt),
          updatedAt: new Date(input.receivedAt),
        })
        .onConflictDoNothing({
          target: [wmsEvents.organizationId, wmsEvents.eventId],
        })
        .returning({ id: wmsEvents.id });
      return row
        ? { kind: "claimed", id: row.id }
        : { kind: "duplicate" };
    },

    async markProcessed(organizationId, id, at) {
      await db
        .update(wmsEvents)
        .set({
          status: "processed",
          processedAt: new Date(at),
          updatedAt: new Date(at),
        })
        .where(
          and(
            eq(wmsEvents.organizationId, organizationId),
            eq(wmsEvents.id, id),
          ),
        );
    },

    async markFailed(organizationId, id, error, at) {
      await db
        .update(wmsEvents)
        .set({
          status: "failed",
          error,
          updatedAt: new Date(at),
        })
        .where(
          and(
            eq(wmsEvents.organizationId, organizationId),
            eq(wmsEvents.id, id),
          ),
        );
    },
  };
}
