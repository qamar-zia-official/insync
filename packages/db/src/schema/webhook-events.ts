import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { channels } from "./channels";

/**
 * Inbound webhook deliveries. The unique `(channel_id, delivery_id)` constraint
 * is the idempotency guarantee — the claim is an `INSERT … ON CONFLICT DO
 * NOTHING RETURNING`, never a read-then-write.
 */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    deliveryId: text("delivery_id").notNull(),
    eventId: text("event_id"),
    topic: text("topic").notNull(),
    status: text("status").notNull().default("received"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(1),
    receivedAt: timestamp("received_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("webhook_events_channel_delivery_key").on(
      table.channelId,
      table.deliveryId,
    ),
    index("webhook_events_channel_status_idx").on(
      table.channelId,
      table.status,
    ),
  ],
);

export type WebhookEventRow = typeof webhookEvents.$inferSelect;
