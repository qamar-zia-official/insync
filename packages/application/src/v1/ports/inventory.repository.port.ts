import type {
  InventoryAdjustmentReason,
  InventoryChangeSource,
  InventoryLevelRecord,
  InventorySnapshot,
  InventorySummary,
  LocationRecord,
  ProductRecord,
  ProviderLocation,
  ProviderProduct,
  ChannelScope,
  SyncCounts,
} from "@repo/domain";

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextOffset: number | null;
}

export interface PageInput {
  readonly limit: number;
  readonly offset: number;
}

export interface ReplaceSnapshotInput {
  readonly scope: ChannelScope;
  readonly syncRunId: string;
  readonly snapshot: InventorySnapshot;
}

export interface UpdateLevelInput {
  readonly scope: ChannelScope;
  readonly levelId: string;
  readonly available: number;
  readonly reason: InventoryAdjustmentReason;
  readonly source: InventoryChangeSource;
  readonly actor: string;
  readonly note: string | null;
}

export interface UpdateLevelResult {
  readonly previous: InventoryLevelRecord;
  readonly level: InventoryLevelRecord;
}

export interface ApplyLevelInput {
  readonly scope: ChannelScope;
  readonly inventoryItemExternalId: string;
  readonly locationExternalId: string;
  readonly available: number;
  readonly providerUpdatedAt: string | null;
  readonly source: InventoryChangeSource;
  readonly reason: InventoryAdjustmentReason;
  readonly actor: string;
}

export interface VariantPatch {
  readonly sku?: string | null;
  readonly tracked?: boolean;
}

/**
 * Persistence port for inventory. `scope` is always the first parameter so a
 * caller can never read or write a row from another channel by guessing an id.
 */
export interface InventoryRepository {
  replaceSnapshot(input: ReplaceSnapshotInput): Promise<SyncCounts>;

  listProducts(scope: ChannelScope, page: PageInput): Promise<Page<ProductRecord>>;
  listLocations(scope: ChannelScope): Promise<readonly LocationRecord[]>;
  listLevels(
    scope: ChannelScope,
    page: PageInput & { readonly locationExternalId?: string },
  ): Promise<Page<InventoryLevelRecord>>;
  findLevel(
    scope: ChannelScope,
    levelId: string,
  ): Promise<InventoryLevelRecord | null>;

  updateLevel(input: UpdateLevelInput): Promise<UpdateLevelResult | null>;
  applyLevel(input: ApplyLevelInput): Promise<InventoryLevelRecord>;
  deleteLevel(
    scope: ChannelScope,
    inventoryItemExternalId: string,
    locationExternalId: string,
  ): Promise<void>;

  upsertProduct(scope: ChannelScope, product: ProviderProduct): Promise<void>;
  deleteProduct(scope: ChannelScope, productExternalId: string): Promise<void>;
  updateVariantByInventoryItem(
    scope: ChannelScope,
    inventoryItemExternalId: string,
    patch: VariantPatch,
  ): Promise<void>;
  upsertLocation(scope: ChannelScope, location: ProviderLocation): Promise<void>;
  deleteLocation(scope: ChannelScope, locationExternalId: string): Promise<void>;

  summarize(
    scope: ChannelScope,
    lowStockThreshold: number,
  ): Promise<InventorySummary>;
}
