import { AppError } from "@repo/domain";
import type { OrderWebhookOrder } from "@repo/application/v1";
import type { OrderPayload, ShopifyAddress } from "./webhook.provider-schema";

function displayName(address: ShopifyAddress | null | undefined): string {
  if (!address) return "";
  if (address.name) return address.name;
  return [address.first_name, address.last_name]
    .filter((part): part is string => Boolean(part))
    .join(" ")
    .trim();
}

export function toOrderWebhookOrder(payload: OrderPayload): OrderWebhookOrder {
  const address = payload.shipping_address;
  if (!address) {
    throw new AppError("validation_failed", {
      context: { provider: "shopify", reason: "missing_shipping_address" },
    });
  }

  const customerName =
    displayName(address) ||
    [payload.customer?.first_name, payload.customer?.last_name]
      .filter((part): part is string => Boolean(part))
      .join(" ")
      .trim() ||
    payload.name ||
    "Unknown customer";

  return {
    externalOrderId: payload.id,
    customerName,
    customerEmail: payload.email ?? payload.customer?.email ?? null,
    shippingAddress: {
      name: displayName(address) || customerName,
      line1: address.address1 ?? "",
      line2: address.address2 ?? null,
      city: address.city ?? "",
      region: address.province_code ?? address.province ?? null,
      postalCode: address.zip ?? "",
      countryCode: address.country_code ?? address.country ?? "",
      phone: address.phone ?? null,
      email: payload.email ?? payload.customer?.email ?? null,
    },
    currency: payload.currency,
    totalAmountCents: payload.total_price,
    warehouseId: null,
    items: payload.line_items.map((item) => ({
      sku: item.sku ?? item.id,
      title: item.title ?? item.sku ?? item.id,
      quantity: item.quantity,
      unitPriceCents: item.price,
    })),
  };
}
