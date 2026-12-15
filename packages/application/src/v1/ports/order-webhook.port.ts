import type {
  OrderSource,
  ProviderKey,
  ShippingAddressRecord,
} from "@repo/domain";

export interface OrderWebhookItem {
  readonly sku: string;
  readonly title: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

export interface OrderWebhookOrder {
  readonly externalOrderId: string;
  readonly customerName: string;
  readonly customerEmail: string | null;
  readonly shippingAddress: ShippingAddressRecord;
  readonly currency: string;
  readonly totalAmountCents: number;
  readonly warehouseId: string | null;
  readonly items: readonly OrderWebhookItem[];
}

export type OrderWebhookEvent =
  | {
      readonly kind: "order_upserted";
      readonly order: OrderWebhookOrder;
      readonly occurredAt: string;
    }
  | {
      readonly kind: "order_cancelled";
      readonly externalOrderId: string;
      readonly reason: string | null;
      readonly occurredAt: string;
    }
  | { readonly kind: "channel_uninstalled" }
  | { readonly kind: "ignored"; readonly topic: string };

export interface VerifiedOrderWebhook {
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly deliveryId: string;
  readonly eventId: string | null;
  readonly topic: string;
}

export type OrderWebhookVerification =
  | { readonly ok: true; readonly value: VerifiedOrderWebhook }
  | { readonly ok: false; readonly reason: string };

export interface OrderWebhookConnector {
  verify(input: {
    readonly rawBody: string;
    readonly headers: Readonly<Record<string, string | undefined>>;
  }): Promise<OrderWebhookVerification>;
  parse(input: {
    readonly rawBody: string;
    readonly verified: VerifiedOrderWebhook;
  }): Promise<OrderWebhookEvent>;
}

export function orderSourceForProvider(provider: ProviderKey): OrderSource {
  return provider === "shopify" ? "shopify" : "tiktok";
}
