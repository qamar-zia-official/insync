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
import { organizations } from "./organizations";

/**
 * Durable OAuth install intent created from the dashboard. The callback must
 * match `state` + `provider` + `external_id` against a pending, unexpired row
 * and atomically claim it before exchanging the authorization code.
 *
 * Authorization codes, HMACs and access tokens are never stored here.
 */
export const pendingInstalls = pgTable(
  "pending_installs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    state: text("state").notNull(),
    scopes: text("scopes").array().notNull(),
    redirectUri: text("redirect_uri").notNull(),
    callbackHost: text("callback_host"),
    providerTimestamp: integer("provider_timestamp"),
    requestId: text("request_id"),
    userAgent: text("user_agent"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "date" }),
    consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "date" }),
    failedAt: timestamp("failed_at", { withTimezone: true, mode: "date" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    failureReason: text("failure_reason"),
    channelId: uuid("channel_id").references(() => channels.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("pending_installs_state_key").on(table.state),
    index("pending_installs_org_shop_idx").on(
      table.organizationId,
      table.provider,
      table.externalId,
      table.status,
    ),
    index("pending_installs_expires_at_idx").on(table.expiresAt),
  ],
);

export type PendingInstallRow = typeof pendingInstalls.$inferSelect;
export type NewPendingInstallRow = typeof pendingInstalls.$inferInsert;
