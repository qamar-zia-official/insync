import { z } from "zod";
import {
  INVENTORY_ADJUSTMENT_REASONS,
  INVENTORY_CHANGE_SOURCES,
  SYNC_STATUSES,
  SYNC_TRIGGERS,
} from "@repo/domain";
import { CursorPageSchema, PageSchema } from "./envelope.schema";

export { ProviderSchema } from "./channel.schema";
export {
  ChannelLevelParamsSchema as InventoryLevelParamsSchema,
  ChannelParamsSchema,
} from "./channel.schema";
export type { ChannelLevelParams as InventoryLevelParams } from "./channel.schema";

export const ProductVariantSchema = z.object({
  id: z.string(),
  externalId: z.string(),
  title: z.string(),
  sku: z.string().nullable(),
  inventoryItemExternalId: z.string().nullable(),
  tracked: z.boolean(),
});
export type ProductVariant = z.infer<typeof ProductVariantSchema>;

export const ProductSchema = z.object({
  id: z.string(),
  externalId: z.string(),
  title: z.string(),
  status: z.string(),
  updatedAt: z.string().nullable(),
  variants: z.array(ProductVariantSchema),
});
export type Product = z.infer<typeof ProductSchema>;

export const LocationSchema = z.object({
  id: z.string(),
  externalId: z.string(),
  name: z.string(),
  isActive: z.boolean(),
});
export type Location = z.infer<typeof LocationSchema>;

export const InventoryLevelSchema = z.object({
  id: z.string(),
  variantExternalId: z.string().nullable(),
  inventoryItemExternalId: z.string(),
  locationExternalId: z.string(),
  available: z.number().int(),
  providerUpdatedAt: z.string().nullable(),
  syncedAt: z.string(),
});
export type InventoryLevel = z.infer<typeof InventoryLevelSchema>;

export const ProviderVariantSchema = z.object({
  externalId: z.string(),
  title: z.string(),
  sku: z.string().nullable(),
  inventoryItemExternalId: z.string().nullable(),
  tracked: z.boolean(),
});
export type ProviderVariant = z.infer<typeof ProviderVariantSchema>;

export const ProviderProductSchema = z.object({
  externalId: z.string(),
  title: z.string(),
  status: z.string(),
  updatedAt: z.string().nullable(),
  variants: z.array(ProviderVariantSchema),
});
export type ProviderProduct = z.infer<typeof ProviderProductSchema>;

export const ProviderLocationSchema = z.object({
  externalId: z.string(),
  name: z.string(),
  isActive: z.boolean(),
});
export type ProviderLocation = z.infer<typeof ProviderLocationSchema>;

export const ProviderInventoryLevelSchema = z.object({
  inventoryItemExternalId: z.string(),
  locationExternalId: z.string(),
  available: z.number().int(),
  updatedAt: z.string().nullable(),
});
export type ProviderInventoryLevel = z.infer<
  typeof ProviderInventoryLevelSchema
>;

export const ListProviderProductsResponseSchema = z.object({
  data: z.array(ProviderProductSchema),
  page: CursorPageSchema,
});
export type ListProviderProductsResponse = z.infer<
  typeof ListProviderProductsResponseSchema
>;

export const ListProviderLocationsResponseSchema = z.object({
  data: z.array(ProviderLocationSchema),
  page: CursorPageSchema,
});
export type ListProviderLocationsResponse = z.infer<
  typeof ListProviderLocationsResponseSchema
>;

export const ListProviderLevelsResponseSchema = z.object({
  data: z.array(ProviderInventoryLevelSchema),
  page: CursorPageSchema,
});
export type ListProviderLevelsResponse = z.infer<
  typeof ListProviderLevelsResponseSchema
>;

export const ProviderInventorySnapshotSchema = z.object({
  products: z.array(ProviderProductSchema),
  locations: z.array(ProviderLocationSchema),
  levels: z.array(ProviderInventoryLevelSchema),
});
export type ProviderInventorySnapshot = z.infer<
  typeof ProviderInventorySnapshotSchema
>;

export const GetProviderInventoryResponseSchema = z.object({
  data: ProviderInventorySnapshotSchema,
});
export type GetProviderInventoryResponse = z.infer<
  typeof GetProviderInventoryResponseSchema
>;

export const InventorySummarySchema = z.object({
  totalProducts: z.number().int(),
  totalVariants: z.number().int(),
  totalLocations: z.number().int(),
  totalLevels: z.number().int(),
  totalAvailable: z.number().int(),
  outOfStock: z.number().int(),
  lowStock: z.number().int(),
});
export type InventorySummary = z.infer<typeof InventorySummarySchema>;

export const SyncCountsSchema = z.object({
  products: z.number().int(),
  variants: z.number().int(),
  locations: z.number().int(),
  levels: z.number().int(),
});
export type SyncCounts = z.infer<typeof SyncCountsSchema>;

export const SyncRunSchema = z.object({
  id: z.string(),
  channelId: z.string().uuid(),
  provider: z.string(),
  trigger: z.enum(SYNC_TRIGGERS),
  status: z.enum(SYNC_STATUSES),
  counts: SyncCountsSchema,
  error: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type SyncRun = z.infer<typeof SyncRunSchema>;

export const ListProductsResponseSchema = z.object({
  data: z.array(ProductSchema),
  page: PageSchema,
});
export type ListProductsResponse = z.infer<typeof ListProductsResponseSchema>;

export const ListLocationsResponseSchema = z.object({
  data: z.array(LocationSchema),
});
export type ListLocationsResponse = z.infer<typeof ListLocationsResponseSchema>;

export const ListLevelsResponseSchema = z.object({
  data: z.array(InventoryLevelSchema),
  page: PageSchema,
});
export type ListLevelsResponse = z.infer<typeof ListLevelsResponseSchema>;

export const InventorySummaryResponseSchema = z.object({
  data: InventorySummarySchema,
});
export type InventorySummaryResponse = z.infer<
  typeof InventorySummaryResponseSchema
>;

export const SyncInventoryRequestSchema = z.strictObject({
  trigger: z.enum(SYNC_TRIGGERS).exclude(["webhook"]).optional(),
});
export type SyncInventoryRequest = z.infer<typeof SyncInventoryRequestSchema>;

export const SyncInventoryResponseSchema = z.object({
  data: z.object({
    run: SyncRunSchema,
    counts: SyncCountsSchema,
  }),
});
export type SyncInventoryResponse = z.infer<typeof SyncInventoryResponseSchema>;

export const AdjustInventoryLevelRequestSchema = z.strictObject({
  available: z.number().int(),
  reason: z.enum(INVENTORY_ADJUSTMENT_REASONS),
  source: z.enum(INVENTORY_CHANGE_SOURCES).optional(),
  note: z.string().trim().max(2_000).optional(),
  applyToProvider: z.boolean().optional(),
});
export type AdjustInventoryLevelRequest = z.infer<
  typeof AdjustInventoryLevelRequestSchema
>;

export const AdjustInventoryLevelResponseSchema = z.object({
  data: InventoryLevelSchema,
});
export type AdjustInventoryLevelResponse = z.infer<
  typeof AdjustInventoryLevelResponseSchema
>;

export const ListSyncRunsResponseSchema = z.object({
  data: z.array(SyncRunSchema),
  page: PageSchema,
});
export type ListSyncRunsResponse = z.infer<typeof ListSyncRunsResponseSchema>;
