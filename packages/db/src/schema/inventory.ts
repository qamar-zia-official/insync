import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { channels } from "./channels";

/**
 * Local projection of a channel's provider catalogue. `last_seen_sync_run_id` is the
 * pruning marker: a full sync writes the current run id on every row it sees,
 * then deletes rows whose marker is older. This makes a full sync correct
 * without relying on interactive transactions (the Neon HTTP driver has none).
 */

export const inventoryProducts = pgTable(
  "inventory_products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull(),
    providerUpdatedAt: timestamp("provider_updated_at", {
      withTimezone: true,
      mode: "date",
    }),
    lastSeenSyncRunId: uuid("last_seen_sync_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("inventory_products_channel_external_key").on(
      table.channelId,
      table.externalId,
    ),
    index("inventory_products_channel_idx").on(table.channelId),
  ],
);

export const inventoryVariants = pgTable(
  "inventory_variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => inventoryProducts.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    sku: text("sku"),
    inventoryItemExternalId: text("inventory_item_external_id"),
    tracked: boolean("tracked").notNull().default(true),
    lastSeenSyncRunId: uuid("last_seen_sync_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("inventory_variants_channel_external_key").on(
      table.channelId,
      table.externalId,
    ),
    index("inventory_variants_inventory_item_idx").on(
      table.channelId,
      table.inventoryItemExternalId,
    ),
    index("inventory_variants_product_idx").on(table.productId),
  ],
);

export const inventoryLocations = pgTable(
  "inventory_locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastSeenSyncRunId: uuid("last_seen_sync_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("inventory_locations_channel_external_key").on(
      table.channelId,
      table.externalId,
    ),
    index("inventory_locations_channel_idx").on(table.channelId),
  ],
);

export const inventoryLevels = pgTable(
  "inventory_levels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => inventoryVariants.id, {
      onDelete: "cascade",
    }),
    inventoryItemExternalId: text("inventory_item_external_id").notNull(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => inventoryLocations.id, { onDelete: "cascade" }),
    available: integer("available").notNull(),
    providerUpdatedAt: timestamp("provider_updated_at", {
      withTimezone: true,
      mode: "date",
    }),
    syncedAt: timestamp("synced_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lastSeenSyncRunId: uuid("last_seen_sync_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("inventory_levels_item_location_key").on(
      table.channelId,
      table.inventoryItemExternalId,
      table.locationId,
    ),
    index("inventory_levels_channel_idx").on(table.channelId),
    index("inventory_levels_location_idx").on(table.channelId, table.locationId),
  ],
);

export const inventoryAdjustments = pgTable(
  "inventory_adjustments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    levelId: uuid("level_id").references(() => inventoryLevels.id, {
      onDelete: "set null",
    }),
    inventoryItemExternalId: text("inventory_item_external_id").notNull(),
    locationExternalId: text("location_external_id").notNull(),
    reason: text("reason").notNull(),
    source: text("source").notNull(),
    delta: integer("delta").notNull(),
    previousAvailable: integer("previous_available").notNull(),
    newAvailable: integer("new_available").notNull(),
    actor: text("actor").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("inventory_adjustments_channel_idx").on(table.channelId),
    index("inventory_adjustments_item_idx").on(
      table.channelId,
      table.inventoryItemExternalId,
    ),
  ],
);

export const inventorySyncRuns = pgTable(
  "inventory_sync_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("running"),
    products: integer("products").notNull().default(0),
    variants: integer("variants").notNull().default(0),
    locations: integer("locations").notNull().default(0),
    levels: integer("levels").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("inventory_sync_runs_channel_idx").on(table.channelId),
    index("inventory_sync_runs_started_idx").on(table.startedAt),
  ],
);

export type InventoryProductRow = typeof inventoryProducts.$inferSelect;
export type InventoryVariantRow = typeof inventoryVariants.$inferSelect;
export type InventoryLocationRow = typeof inventoryLocations.$inferSelect;
export type InventoryLevelRow = typeof inventoryLevels.$inferSelect;
export type InventoryAdjustmentRow = typeof inventoryAdjustments.$inferSelect;
export type InventorySyncRunRow = typeof inventorySyncRuns.$inferSelect;
