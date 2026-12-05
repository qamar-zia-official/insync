import type {
  ProviderInventoryLevel,
  ProviderLocation,
  ProviderProduct,
} from "@repo/domain";
import { computeAvailable } from "@repo/domain";
import type {
  InventoryItemsPage,
  LocationsPage,
  ProductsPage,
} from "./inventory.provider-schema";

const GID_PREFIX = "gid://";

/** Shopify GIDs are unstable to compare across APIs; keep the trailing id. */
export function externalIdFromGid(value: string): string {
  if (!value.startsWith(GID_PREFIX)) return value;
  const index = value.lastIndexOf("/");
  return index === -1 ? value : value.slice(index + 1);
}

export function toGid(resource: string, externalId: string): string {
  if (externalId.startsWith(GID_PREFIX)) return externalId;
  return `${GID_PREFIX}shopify/${resource}/${externalId}`;
}

export function toProviderProducts(page: ProductsPage): ProviderProduct[] {
  return page.products.edges.map(({ node }) => ({
    externalId: externalIdFromGid(node.id),
    title: node.title,
    status: node.status,
    updatedAt: node.updatedAt,
    variants: node.variants.edges.map(({ node: variant }) => ({
      externalId: externalIdFromGid(variant.id),
      title: variant.title,
      sku: variant.sku,
      inventoryItemExternalId: variant.inventoryItem
        ? externalIdFromGid(variant.inventoryItem.id)
        : null,
      tracked: variant.inventoryItem?.tracked ?? false,
    })),
  }));
}

export function toProviderLocations(page: LocationsPage): ProviderLocation[] {
  return page.locations.edges.map(({ node }) => ({
    externalId: externalIdFromGid(node.id),
    name: node.name,
    isActive: node.isActive,
  }));
}

export function toProviderLevels(
  page: InventoryItemsPage,
): ProviderInventoryLevel[] {
  const levels: ProviderInventoryLevel[] = [];
  for (const item of page.inventoryItems.edges) {
    const inventoryItemExternalId = externalIdFromGid(item.node.id);
    for (const level of item.node.inventoryLevels.edges) {
      levels.push({
        inventoryItemExternalId,
        locationExternalId: externalIdFromGid(level.node.location.id),
        available: computeAvailable(level.node.quantities),
        updatedAt: level.node.updatedAt,
      });
    }
  }
  return levels;
}
