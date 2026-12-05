import {
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { channels } from "./channels";

/**
 * Provider credentials, separated from the channel registry so a channel can
 * exist (and be displayed) without exposing a token, and so a provider swap
 * does not reshape the registry.
 *
 * Tokens are written by the application layer only; nothing outside `@repo/db`
 * ever reads the raw columns except the repository that rehydrates them for the
 * connector credential resolver.
 */
export const channelCredentials = pgTable(
  "channel_credentials",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    accessToken: text("access_token").notNull(),
    scope: text("scope").notNull(),
    refreshToken: text("refresh_token"),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("channel_credentials_channel_id_key").on(table.channelId),
  ],
);

export type ChannelCredentialRow = typeof channelCredentials.$inferSelect;
export type NewChannelCredentialRow = typeof channelCredentials.$inferInsert;
