
import { AppError } from "@repo/domain";
import type {
  InventoryWebhookConnector,
  InventoryWebhookEvent,
  VerifiedWebhook,
  WebhookVerification,
} from "@repo/application/v1";
import type { z } from "zod";
import { normalizeShopDomain } from "./config";
import {
  InventoryItemUpdatePayloadSchema,
  LevelConnectPayloadSchema,
  LevelDisconnectPayloadSchema,
  LevelUpdatePayloadSchema,
  LocationDeletePayloadSchema,
  LocationPayloadSchema,
  ProductDeletePayloadSchema,
  ProductPayloadSchema,
} from "./webhook.provider-schema";
import {
  toProviderLocation,
  toProviderProduct,
} from "./webhook.translate";

export interface ShopifyWebhookConnectorConfig {
  readonly webhookSecret: string;
}

const HMAC_HEADER = "x-shopify-hmac-sha256";
const TOPIC_HEADER = "x-shopify-topic";
const SHOP_HEADER = "x-shopify-shop-domain";
const DELIVERY_HEADER = "x-shopify-webhook-id";
const EVENT_HEADER = "x-shopify-event-id";

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < view.length; index += chunkSize) {
    binary += String.fromCharCode(...view.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function timingSafeEqual(left: string, right: string): boolean {
  let mismatch = left.length === right.length ? 0 : 1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |=
      (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

async function computeHmac(
  secret: string,
  body: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(body),
  );
  return toBase64(signature);
}

function parsePayload<T>(
  schema: z.ZodType<T>,
  rawBody: string,
  topic: string,
): T {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch (error) {
    throw new AppError("validation_failed", {
      cause: error,
      context: { provider: "shopify", topic, reason: "invalid_json" },
    });
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new AppError("validation_failed", {
      cause: result.error,
      context: {
        provider: "shopify",
        topic,
        reason: "invalid_payload",
        issues: result.error.issues.length,
      },
    });
  }
  return result.data;
}

export function createShopifyWebhookConnector(
  config: ShopifyWebhookConnectorConfig,
): InventoryWebhookConnector {
  return {
    async verify(input): Promise<WebhookVerification> {
      const signature = input.headers[HMAC_HEADER];
      const topic = input.headers[TOPIC_HEADER];
      const shop = input.headers[SHOP_HEADER];
      const deliveryId = input.headers[DELIVERY_HEADER];
      const eventId = input.headers[EVENT_HEADER] ?? null;

      if (!signature) return { ok: false, reason: "missing_signature" };
      if (!topic) return { ok: false, reason: "missing_topic" };
      if (!shop) return { ok: false, reason: "missing_shop" };
      if (!deliveryId) return { ok: false, reason: "missing_delivery_id" };

      const expected = await computeHmac(
        config.webhookSecret,
        input.rawBody,
      );
      if (!timingSafeEqual(expected, signature)) {
        return { ok: false, reason: "invalid_signature" };
      }

      return {
        ok: true,
        value: {
          provider: "shopify",
          externalId: normalizeShopDomain(shop),
          deliveryId,
          eventId,
          topic,
        },
      };
    },

    parse(input): InventoryWebhookEvent {
      const { topic } = input.verified;
      switch (topic) {
        case "inventory_levels/update": {
          const payload = parsePayload(
            LevelUpdatePayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "inventory_level_updated",
            inventoryItemExternalId: payload.inventory_item_id,
            locationExternalId: payload.location_id,
            available: payload.available,
            updatedAt: payload.updated_at ?? null,
          };
        }
        case "inventory_levels/connect": {
          const payload = parsePayload(
            LevelConnectPayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "inventory_level_updated",
            inventoryItemExternalId: payload.inventory_item_id,
            locationExternalId: payload.location_id,
            available: payload.available ?? 0,
            updatedAt: payload.updated_at ?? null,
          };
        }
        case "inventory_levels/disconnect": {
          const payload = parsePayload(
            LevelDisconnectPayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "level_disconnected",
            inventoryItemExternalId: payload.inventory_item_id,
            locationExternalId: payload.location_id,
          };
        }
        case "inventory_items/update": {
          const payload = parsePayload(
            InventoryItemUpdatePayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "inventory_item_updated",
            inventoryItemExternalId: payload.id,
            sku: payload.sku ?? undefined,
            tracked: payload.tracked ?? undefined,
          };
        }
        case "products/create":
        case "products/update": {
          const payload = parsePayload(
            ProductPayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "product_upserted",
            product: toProviderProduct(payload),
          };
        }
        case "products/delete": {
          const payload = parsePayload(
            ProductDeletePayloadSchema,
            input.rawBody,
            topic,
          );
          return { kind: "product_deleted", productExternalId: payload.id };
        }
        case "locations/create":
        case "locations/update": {
          const payload = parsePayload(
            LocationPayloadSchema,
            input.rawBody,
            topic,
          );
          return {
            kind: "location_upserted",
            location: toProviderLocation(payload),
          };
        }
        case "locations/delete":
        case "locations/deactivate": {
          const payload = parsePayload(
            LocationDeletePayloadSchema,
            input.rawBody,
            topic,
          );
          return { kind: "location_deleted", locationExternalId: payload.id };
        }
        case "app/uninstalled":
          return { kind: "channel_uninstalled" };
        default:
          return { kind: "ignored", topic };
      }
    },
  };
}
