import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";

/**
 * A provider-connected sales channel owned by an organization.
 *
 * `provider` + `external_id` is the stable global identity (a Shopify shop
 * domain, a TikTok shop id, a 3PL account id), so a webhook can resolve its
 * channel without knowing the organization. The `organization_id` foreign key
 * makes tenancy explicit for every read and write.
 */
export const channels = pgTable(
  "channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    name: text("name"),
    status: text("status").notNull().default("active"),
    installedAt: timestamp("installed_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    uninstalledAt: timestamp("uninstalled_at", {
      withTimezone: true,
      mode: "date",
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
    uniqueIndex("channels_provider_external_id_key").on(
      table.provider,
      table.externalId,
    ),
    index("channels_organization_idx").on(table.organizationId),
    index("channels_provider_idx").on(table.provider),
  ],
);

export type ChannelRow = typeof channels.$inferSelect;
export type NewChannelRow = typeof channels.$inferInsert;
