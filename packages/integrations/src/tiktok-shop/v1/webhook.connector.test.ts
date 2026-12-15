import { describe, expect, test } from "bun:test";
import type { OrderWebhookOrder } from "@repo/application/v1";
import { createTikTokShopWebhookConnector } from "./webhook.connector";

const APP_KEY = "app-key";
const APP_SECRET = "app-secret";
const SHOP_ID = "7494049642642441621";
const NOW = new Date("2026-11-02T00:00:00.000Z");

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function payload(status: string): string {
  return JSON.stringify({
    type: 1,
    tts_notification_id: "7327112393057371910",
    shop_id: SHOP_ID,
    timestamp: 1775122114,
    data: {
      event_id: "order_event_001",
      order_id: "577000000000000001",
      order_status: status,
      update_time: 1775122100,
    },
  });
}

const order: OrderWebhookOrder = {
  externalOrderId: "577000000000000001",
  customerName: "Ada Lovelace",
  customerEmail: null,
  shippingAddress: {
    name: "Ada Lovelace",
    line1: "1 Analytical Engine Way",
    line2: null,
    city: "London",
    region: null,
    postalCode: "N1 1AA",
    countryCode: "GB",
    phone: null,
    email: null,
  },
  currency: "GBP",
  totalAmountCents: 12050,
  warehouseId: null,
  items: [
    {
      sku: "PUNCH-1",
      title: "Punch card",
      quantity: 2,
      unitPriceCents: 6025,
    },
  ],
};

async function parse(
  body: string,
  connector = createTikTokShopWebhookConnector({
    appKey: APP_KEY,
    appSecret: APP_SECRET,
    now: () => NOW,
  }),
) {
  const verification = await connector.verify({
    rawBody: body,
    headers: { authorization: await hmacHex(APP_SECRET, APP_KEY + body) },
  });
  if (!verification.ok) throw new Error("expected verification");
  return {
    verification,
    event: await connector.parse({ rawBody: body, verified: verification.value }),
  };
}

describe("TikTok Shop webhook connector", () => {
  test("verifies over the raw body and extracts the delivery identity", async () => {
    const body = payload("AWAITING_SHIPMENT");
    const { verification } = await parse(body);

    expect(verification.value.provider).toBe("tiktok");
    expect(verification.value.externalId).toBe(SHOP_ID);
    expect(verification.value.deliveryId).toBe("7327112393057371910");
    expect(verification.value.eventId).toBe("order_event_001");
    expect(verification.value.topic).toBe("1");
  });

  test("translates a cancellation without fetching the order", async () => {
    const { event } = await parse(payload("CANCELLED"));
    expect(event).toEqual({
      kind: "order_cancelled",
      externalOrderId: "577000000000000001",
      reason: "CANCELLED",
      occurredAt: new Date(1775122100 * 1000).toISOString(),
    });
  });

  test("fetches order details when a fetcher is configured", async () => {
    const connector = createTikTokShopWebhookConnector({
      appKey: APP_KEY,
      appSecret: APP_SECRET,
      now: () => NOW,
      fetchOrder: {
        async fetch() {
          return order;
        },
      },
    });
    const { event } = await parse(payload("AWAITING_SHIPMENT"), connector);
    expect(event).toEqual({
      kind: "order_upserted",
      order,
      occurredAt: new Date(1775122100 * 1000).toISOString(),
    });
  });

  test("ignores an order event when no fetcher is configured", async () => {
    const { event } = await parse(payload("AWAITING_SHIPMENT"));
    expect(event).toEqual({
      kind: "ignored",
      topic: "order_fetch_not_configured",
    });
  });

  test("rejects a tampered body", async () => {
    const connector = createTikTokShopWebhookConnector({
      appKey: APP_KEY,
      appSecret: APP_SECRET,
      now: () => NOW,
    });
    const body = payload("AWAITING_SHIPMENT");
    const verification = await connector.verify({
      rawBody: body,
      headers: {
        authorization: await hmacHex(APP_SECRET, `${APP_KEY}${body}x`),
      },
    });
    expect(verification).toEqual({ ok: false, reason: "invalid_signature" });
  });
});
