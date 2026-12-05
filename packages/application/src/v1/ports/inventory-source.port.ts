import type {
  InventorySnapshot,
  ProviderInventoryLevel,
  ProviderKey,
  ProviderLocation,
  ProviderProduct,
  ChannelScope,
} from "@repo/domain";

export interface SetAvailableLevelInput {
  readonly scope: ChannelScope;
  readonly inventoryItemExternalId: string;
  readonly locationExternalId: string;
  readonly available: number;
}

export interface ProviderPageInput {
  readonly scope: ChannelScope;
  readonly limit: number;
  readonly cursor: string | null;
}

export interface ProviderProductPage {
  readonly items: readonly ProviderProduct[];
  readonly nextCursor: string | null;
}

export interface ProviderLocationPage {
  readonly items: readonly ProviderLocation[];
  readonly nextCursor: string | null;
}

export interface ProviderInventoryLevelPage {
  readonly items: readonly ProviderInventoryLevel[];
  readonly nextCursor: string | null;
}

/**
 * A provider that inventory can be synchronised with. Implementations live in
 * `@repo/integrations`; the application only sees this port.
 */

export interface InventorySource {
  fetchSnapshot(input: {
    readonly scope: ChannelScope;
  }): Promise<InventorySnapshot>;
  fetchProductsPage(input: ProviderPageInput): Promise<ProviderProductPage>;
  fetchLocationsPage(input: ProviderPageInput): Promise<ProviderLocationPage>;
  fetchInventoryLevelsPage(
    input: ProviderPageInput,
  ): Promise<ProviderInventoryLevelPage>;
  setAvailableLevel(input: SetAvailableLevelInput): Promise<void>;
}

export interface InventorySourceRegistry {
  get(provider: ProviderKey): InventorySource;
}
