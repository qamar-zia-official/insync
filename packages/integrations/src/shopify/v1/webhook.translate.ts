import type { ProviderLocation, ProviderProduct } from "@repo/domain";
import type {
  LocationPayload,
  ProductPayload,
} from "./webhook.provider-schema";

export function toProviderProduct(payload: ProductPayload): ProviderProduct {
  return {
    externalId: payload.id,
    title: payload.title ?? "",
    status: payload.status ?? "active",
    updatedAt: payload.updated_at ?? null,
    variants: (payload.variants ?? []).map((variant) => ({
      externalId: variant.id,
      title: variant.title ?? "",
      sku: variant.sku ?? null,
      inventoryItemExternalId: variant.inventory_item_id ?? null,
      tracked: variant.inventory_management !== null,
    })),
  };
}

export function toProviderLocation(payload: LocationPayload): ProviderLocation {
  return {
    externalId: payload.id,
    name: payload.name ?? `Location ${payload.id}`,
    isActive: payload.active ?? true,
  };
}
