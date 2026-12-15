import { AppError } from "@repo/domain";
import type {
  OrderWebhookConnector,
  OrderWebhookEvent,
  OrderWebhookOrder,
  OrderWebhookVerification,
  VerifiedOrderWebhook,
} from "@repo/application/v1";
import { z } from "zod";

const id = z
  .union([z.string(), z.number()])
  .transform((value) => String(value));

const WebhookPayloadSchema = z.object({
  type: z.coerce.number().int(),
  tts_notification_id: id,
  shop_id: id,
  timestamp: z.coerce.number().int(),
  data: z
    .object({
      event_id: z.string().nullish(),
      order_id: id.nullish(),
      order_status: z.string().nullish(),
      update_time: z.coerce.number().int().nullish(),
      cancel_reason: z.string().nullish(),
    })
    .nullish(),
});

type WebhookPayload = z.infer<typeof WebhookPayloadSchema>;

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacHex(secret: string, value: string): Promise<string> {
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
    encoder.encode(value),
  );
  return toHex(signature);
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

function parsePayload(rawBody: string): WebhookPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const parsed = WebhookPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface TikTokShopOrderFetcher {
  fetch(input: {
    readonly externalId: string;
    readonly orderId: string;
  }): Promise<OrderWebhookOrder | null>;
}

export interface TikTokShopWebhookConnectorConfig {
  readonly appKey: string;
  readonly appSecret: string;
  readonly now?: () => Date;
  readonly fetchOrder?: TikTokShopOrderFetcher;
}

const ORDER_STATUS_CHANGE = 1;

function isCancelled(status: string | null | undefined): boolean {
  return status?.toUpperCase().includes("CANCEL") ?? false;
}

export function createTikTokShopWebhookConnector(
  config: TikTokShopWebhookConnectorConfig,
): OrderWebhookConnector {
  const now = config.now ?? (() => new Date());

  return {
    async verify(input): Promise<OrderWebhookVerification> {
      const signature = input.headers.authorization;
      if (!signature) return { ok: false, reason: "missing_signature" };

      const expected = await hmacHex(
        config.appSecret,
        `${config.appKey}${input.rawBody}`,
      );
      if (!timingSafeEqual(expected, signature)) {
        return { ok: false, reason: "invalid_signature" };
      }

      const payload = parsePayload(input.rawBody);
      if (!payload) {
        return { ok: false, reason: "invalid_payload" };
      }

      const value: VerifiedOrderWebhook = {
        provider: "tiktok",
        externalId: payload.shop_id,
        deliveryId: payload.tts_notification_id,
        eventId: payload.data?.event_id ?? null,
        topic: String(payload.type),
      };
      return { ok: true, value };
    },

    async parse(input: {
      readonly rawBody: string;
      readonly verified: VerifiedOrderWebhook;
    }): Promise<OrderWebhookEvent> {
      const payload = parsePayload(input.rawBody);
      if (!payload) {
        throw new AppError("validation_failed", {
          context: { provider: "tiktok", reason: "invalid_payload" },
        });
      }

      if (payload.type !== ORDER_STATUS_CHANGE) {
        return { kind: "ignored", topic: String(payload.type) };
      }

      const data = payload.data;
      if (!data?.order_id) {
        return { kind: "ignored", topic: "order_status_change_missing_order" };
      }

      const occurredAt = data.update_time
        ? new Date(data.update_time * 1000).toISOString()
        : now().toISOString();

      if (isCancelled(data.order_status)) {
        return {
          kind: "order_cancelled",
          externalOrderId: data.order_id,
          reason: data.cancel_reason ?? data.order_status ?? null,
          occurredAt,
        };
      }

      if (!config.fetchOrder) {
        return { kind: "ignored", topic: "order_fetch_not_configured" };
      }

      const order = await config.fetchOrder.fetch({
        externalId: input.verified.externalId,
        orderId: data.order_id,
      });
      if (!order) {
        return { kind: "ignored", topic: "order_not_found" };
      }

      return { kind: "order_upserted", order, occurredAt };
    },
  };
}
