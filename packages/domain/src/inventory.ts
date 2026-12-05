import { AppError } from "./errors/app-error";
import type { ProviderKey } from "./channel";

/**
 * Inventory domain.
 *
 * Everything here is provider-neutral. A provider (Shopify, TikTok, a 3PL, …)
 * is reduced to an `InventorySnapshot` at the integration boundary before it
 * ever reaches this layer.
 */

export const CHANNEL_STATUSES = ["active", "uninstalled"] as const;

export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export function toChannelStatus(value: string): ChannelStatus {
  if (!(CHANNEL_STATUSES as readonly string[]).includes(value)) {
    throw new AppError("validation_failed", { context: { status: value } });
  }
  return value as ChannelStatus;
}

export interface ChannelRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly name: string | null;
  readonly status: ChannelStatus;
  readonly installedAt: string;
  readonly uninstalledAt: string | null;
}

export interface ChannelCredentials {
  readonly accessToken: string;
  readonly scope: string;
  readonly refreshToken: string | null;
  readonly expiresAt: string | null;
}

export interface ProductRecord {
  readonly id: string;
  readonly externalId: string;
  readonly title: string;
  readonly status: string;
  readonly updatedAt: string | null;
  readonly variants: readonly ProductVariantRecord[];
}

export interface ProductVariantRecord {
  readonly id: string;
  readonly productId: string;
  readonly externalId: string;
  readonly title: string;
  readonly sku: string | null;
  readonly inventoryItemExternalId: string | null;
  readonly tracked: boolean;
}

export interface LocationRecord {
  readonly id: string;
  readonly externalId: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface InventoryLevelRecord {
  readonly id: string;
  readonly variantExternalId: string | null;
  readonly inventoryItemExternalId: string;
  readonly locationExternalId: string;
  readonly available: number;
  readonly providerUpdatedAt: string | null;
  readonly syncedAt: string;
}

/**
 * The neutral snapshot a provider connector produces. This is the *only*
 * inventory shape that crosses the integration boundary.
 */
export interface InventorySnapshot {
  readonly products: readonly ProviderProduct[];
  readonly locations: readonly ProviderLocation[];
  readonly levels: readonly ProviderInventoryLevel[];
}

export interface ProviderProduct {
  readonly externalId: string;
  readonly title: string;
  readonly status: string;
  readonly updatedAt: string | null;
  readonly variants: readonly ProviderVariant[];
}

export interface ProviderVariant {
  readonly externalId: string;
  readonly title: string;
  readonly sku: string | null;
  readonly inventoryItemExternalId: string | null;
  readonly tracked: boolean;
}

export interface ProviderLocation {
  readonly externalId: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface ProviderInventoryLevel {
  readonly inventoryItemExternalId: string;
  readonly locationExternalId: string;
  readonly available: number;
  readonly updatedAt: string | null;
}

/**
 * Reasons accepted for an inventory adjustment. The first block is the
 * provider-neutral set we own; the remainder mirrors the reasons Shopify
 * documents so an inbound provider adjustment can be stored without lossy
 * translation.
 */

export const INVENTORY_ADJUSTMENT_REASONS = [
  "correction",
  "received",
  "restock",
  "returned",
  "damaged",
  "shrinkage",
  "cycle_count_available",
  "movement_created",
  "movement_updated",
  "reservation_created",
  "reservation_deleted",
] as const;

export type InventoryAdjustmentReason =
  (typeof INVENTORY_ADJUSTMENT_REASONS)[number];

export function toInventoryAdjustmentReason(
  value: string,
): InventoryAdjustmentReason {
  if (!(INVENTORY_ADJUSTMENT_REASONS as readonly string[]).includes(value)) {
    throw new AppError("validation_failed", {
      context: { reason: value },
    });
  }
  return value as InventoryAdjustmentReason;
}

export const INVENTORY_CHANGE_SOURCES = [
  "sync",
  "webhook",
  "manual",
  "provider",
] as const;

export type InventoryChangeSource = (typeof INVENTORY_CHANGE_SOURCES)[number];

export interface InventoryAdjustmentRecord {
  readonly id: string;
  readonly inventoryItemExternalId: string;
  readonly locationExternalId: string;
  readonly reason: InventoryAdjustmentReason;
  readonly source: InventoryChangeSource;
  readonly delta: number;
  readonly previousAvailable: number;
  readonly newAvailable: number;
  readonly actor: string;
  readonly note: string | null;
  readonly createdAt: string;
}

/** Available is derived, never stored as a second counter. */
export function computeAvailable(
  quantities: readonly { readonly name: string; readonly quantity: number }[],
): number {
  return quantities
    .filter((entry) => entry.name === "available")
    .reduce((total, entry) => total + entry.quantity, 0);
}

export function isLowStock(available: number, threshold: number): boolean {
  return available <= threshold;
}

export interface InventorySummary {
  readonly totalProducts: number;
  readonly totalVariants: number;
  readonly totalLocations: number;
  readonly totalLevels: number;
  readonly totalAvailable: number;
  readonly outOfStock: number;
  readonly lowStock: number;
}

export interface InventorySummarySource {
  readonly products: number;
  readonly variants: number;
  readonly locations: number;
  readonly levels: readonly Pick<InventoryLevelRecord, "available">[];
}

export function summarizeInventory(
  source: InventorySummarySource,
  lowStockThreshold: number,
): InventorySummary {
  return source.levels.reduce<InventorySummary>(
    (summary, level) => ({
      ...summary,
      totalLevels: summary.totalLevels + 1,
      totalAvailable: summary.totalAvailable + level.available,
      outOfStock: summary.outOfStock + (level.available <= 0 ? 1 : 0),
      lowStock:
        summary.lowStock +
        (isLowStock(level.available, lowStockThreshold) ? 1 : 0),
    }),
    {
      totalProducts: source.products,
      totalVariants: source.variants,
      totalLocations: source.locations,
      totalLevels: 0,
      totalAvailable: 0,
      outOfStock: 0,
      lowStock: 0,
    },
  );
}
