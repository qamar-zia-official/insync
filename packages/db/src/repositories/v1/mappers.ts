import type {
  InventoryLevelRecord,
  LocationRecord,
  ProductRecord,
  ProductVariantRecord,
  ChannelRecord,
  OrganizationRecord,
  PendingInstallRecord,
  SyncRunRecord,
} from "@repo/domain";
import type {
  InventoryLevelRow,
  InventoryLocationRow,
  InventoryProductRow,
  InventorySyncRunRow,
  InventoryVariantRow,
  ChannelRow,
  OrganizationRow,
  PendingInstallRow,
} from "../../schema/schema";

export function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function toChannelRecord(row: ChannelRow): ChannelRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider as ChannelRecord["provider"],
    externalId: row.externalId,
    name: row.name,
    status: row.status as ChannelRecord["status"],
    installedAt: row.installedAt.toISOString(),
    uninstalledAt: toIso(row.uninstalledAt),
  };
}

export function toOrganizationRecord(
  row: OrganizationRow,
): OrganizationRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPendingInstallRecord(
  row: PendingInstallRow,
): PendingInstallRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider as PendingInstallRecord["provider"],
    externalId: row.externalId,
    state: row.state,
    scopes: row.scopes,
    redirectUri: row.redirectUri,
    callbackHost: row.callbackHost,
    providerTimestamp: row.providerTimestamp,
    requestId: row.requestId,
    userAgent: row.userAgent,
    status: row.status as PendingInstallRecord["status"],
    expiresAt: row.expiresAt.toISOString(),
    claimedAt: toIso(row.claimedAt),
    consumedAt: toIso(row.consumedAt),
    failedAt: toIso(row.failedAt),
    revokedAt: toIso(row.revokedAt),
    failureReason: row.failureReason,
    channelId: row.channelId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toProductRecord(
  row: InventoryProductRow,
  variants: readonly InventoryVariantRow[],
): ProductRecord {
  return {
    id: row.id,
    externalId: row.externalId,
    title: row.title,
    status: row.status,
    updatedAt: toIso(row.providerUpdatedAt),
    variants: variants.map(toVariantRecord),
  };
}

export function toVariantRecord(row: InventoryVariantRow): ProductVariantRecord {
  return {
    id: row.id,
    productId: row.productId,
    externalId: row.externalId,
    title: row.title,
    sku: row.sku,
    inventoryItemExternalId: row.inventoryItemExternalId,
    tracked: row.tracked,
  };
}

export function toLocationRecord(row: InventoryLocationRow): LocationRecord {
  return {
    id: row.id,
    externalId: row.externalId,
    name: row.name,
    isActive: row.isActive,
  };
}

export function toLevelRecord(
  row: InventoryLevelRow,
  variantExternalId: string | null,
  locationExternalId: string,
): InventoryLevelRecord {
  return {
    id: row.id,
    variantExternalId,
    inventoryItemExternalId: row.inventoryItemExternalId,
    locationExternalId,
    available: row.available,
    providerUpdatedAt: toIso(row.providerUpdatedAt),
    syncedAt: row.syncedAt.toISOString(),
  };
}

export function toSyncRunRecord(row: InventorySyncRunRow): SyncRunRecord {
  return {
    id: row.id,
    channelId: row.channelId,
    provider: row.provider,
    trigger: row.trigger as SyncRunRecord["trigger"],
    status: row.status as SyncRunRecord["status"],
    counts: {
      products: row.products,
      variants: row.variants,
      locations: row.locations,
      levels: row.levels,
    },
    error: row.error,
    startedAt: row.startedAt.toISOString(),
    finishedAt: toIso(row.finishedAt),
  };
}
