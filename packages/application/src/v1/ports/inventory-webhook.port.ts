import type {
  ProviderKey,
  ProviderLocation,
  ProviderProduct,
} from "@repo/domain";

/**
 * Provider-neutral inventory webhook events. Provider connectors translate
 * their raw payload into one of these; the application never sees a provider
 * payload.
 */
export type InventoryWebhookEvent =
  | {
      readonly kind: "inventory_level_updated";
      readonly inventoryItemExternalId: string;
      readonly locationExternalId: string;
      readonly available: number;
      readonly updatedAt: string | null;
    }
  | {
      readonly kind: "inventory_item_updated";
      readonly inventoryItemExternalId: string;
      readonly sku?: string | null;
      readonly tracked?: boolean;
    }
  | { readonly kind: "product_upserted"; readonly product: ProviderProduct }
  | { readonly kind: "product_deleted"; readonly productExternalId: string }
  | { readonly kind: "location_upserted"; readonly location: ProviderLocation }
  | { readonly kind: "location_deleted"; readonly locationExternalId: string }
  | {
      readonly kind: "level_disconnected";
      readonly inventoryItemExternalId: string;
      readonly locationExternalId: string;
    }
  | { readonly kind: "channel_uninstalled" }
  | { readonly kind: "ignored"; readonly topic: string };

/**
 * What a provider can prove on its own: the sender and the remote identity.
 * The owning organization is resolved from the channel registry by the
 * application layer, never trusted from a header.
 */
export interface VerifiedWebhook {
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly deliveryId: string;
  readonly eventId: string | null;
  readonly topic: string;
}

export type WebhookVerification =
  | { readonly ok: true; readonly value: VerifiedWebhook }
  | { readonly ok: false; readonly reason: string };

export interface InventoryWebhookConnector {
  /** Verify the sender over the raw body, before any JSON parsing. */
  verify(input: {
    readonly rawBody: string;
    readonly headers: Readonly<Record<string, string | undefined>>;
  }): Promise<WebhookVerification>;
  /** Translate a verified payload into a neutral event. Throws `AppError`. */
  parse(input: {
    readonly rawBody: string;
    readonly verified: VerifiedWebhook;
  }): InventoryWebhookEvent;
}
