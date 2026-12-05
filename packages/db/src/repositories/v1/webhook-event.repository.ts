import type { ChannelScope } from "@repo/domain";
import type {
  ClaimWebhookInput,
  ClaimWebhookResult,
  WebhookEventRepository,
} from "@repo/application/v1";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../client";
import { webhookEvents } from "../../schema/schema";
import { requireChannelId } from "./scope";

export function createWebhookEventRepository(
  db: Database,
): WebhookEventRepository {
  return {
    async claim(input: ClaimWebhookInput): Promise<ClaimWebhookResult> {
      const channelId = await requireChannelId(db, input.scope);
      if (!channelId) {
        return { kind: "unknown_channel" };
      }
      const [row] = await db
        .insert(webhookEvents)
        .values({
          channelId,
          provider: input.scope.provider,
          deliveryId: input.deliveryId,
          eventId: input.eventId,
          topic: input.topic,
          status: "processing",
          receivedAt: new Date(input.receivedAt),
          updatedAt: new Date(input.receivedAt),
        })
        .onConflictDoNothing({
          target: [webhookEvents.channelId, webhookEvents.deliveryId],
        })
        .returning({ id: webhookEvents.id });

      return row
        ? { kind: "claimed", id: row.id }
        : { kind: "duplicate" };
    },

    async markProcessed(
      scope: ChannelScope,
      id: string,
      at: string,
    ): Promise<void> {
      const channelId = await requireChannelId(db, scope);
      if (!channelId) return;
      await db
        .update(webhookEvents)
        .set({
          status: "processed",
          processedAt: new Date(at),
          updatedAt: new Date(at),
        })
        .where(
          and(eq(webhookEvents.id, id), eq(webhookEvents.channelId, channelId)),
        );
    },

    async markFailed(
      scope: ChannelScope,
      id: string,
      error: string,
      at: string,
    ): Promise<void> {
      const channelId = await requireChannelId(db, scope);
      if (!channelId) return;
      await db
        .update(webhookEvents)
        .set({
          status: "failed",
          error,
          attempts: sql`${webhookEvents.attempts} + 1`,
          updatedAt: new Date(at),
        })
        .where(
          and(eq(webhookEvents.id, id), eq(webhookEvents.channelId, channelId)),
        );
    },
  };
}
