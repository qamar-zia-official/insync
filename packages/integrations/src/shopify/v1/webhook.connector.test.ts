import { describe, expect, test } from "bun:test";
import { createShopifyWebhookConnector } from "./webhook.connector";

const SECRET = "test-webhook-secret";
const NOW = new Date("2026-11-02T00:00:00.000Z");

async function sign(body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(body),
  );
  return Buffer.from(new Uint8Array(signature)).toString("base64");
}

function headers(
  signature: string,
  topic = "orders/create",
): Record<string, string> {
  return {
    "x-shopify-hmac-sha256": signature,
    "x-shopify-topic": topic,
    "x-shopify-shop-domain": "Demo.myshopify.com",
    "x-shopify-webhook-id": "delivery-1",
    "x-shopify-event-id": "event-1",
  };
}

function orderBody() {
  return JSON.stringify({
    id: 1001,
    name: "#1001",
    email: "ada@example.com",
    currency: "GBP",
    total_price: "120.50",
    created_at: "2026-11-01T10:00:00.000Z",
    shipping_address: {
      first_name: "Ada",
      last_name: "Lovelace",
      address1: "1 Analytical Engine Way",
      address2: null,
      city: "London",
      province_code: "LDN",
      country_code: "GB",
      zip: "N1 1AA",
      phone: null,
    },
    line_items: [
      {
        id: 501,
        title: "Punch card",
        sku: "PUNCH-1",
        quantity: 2,
        price: "60.25",
      },
    ],
  });
}

describe("Shopify webhook connector", () => {
  test("verifies an authentic body over the raw bytes", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
      now: () => NOW,
    });
    const rawBody = orderBody();
    const verification = await connector.verify({
      rawBody,
      headers: headers(await sign(rawBody)),
    });

    expect(verification.ok).toBe(true);
    if (verification.ok) {
      expect(verification.value.provider).toBe("shopify");
      expect(verification.value.externalId).toBe("demo.myshopify.com");
      expect(verification.value.deliveryId).toBe("delivery-1");
    }
  });

  test("rejects a tampered body", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
      now: () => NOW,
    });
    const signature = await sign(orderBody());
    const verification = await connector.verify({
      rawBody: JSON.stringify({ tampered: true }),
      headers: headers(signature),
    });

    expect(verification).toEqual({
      ok: false,
      reason: "invalid_signature",
    });
  });

  test("translates an order into a neutral upsert event", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
      now: () => NOW,
    });
    const rawBody = orderBody();
    const verification = await connector.verify({
      rawBody,
      headers: headers(await sign(rawBody)),
    });
    if (!verification.ok) throw new Error("expected verification");

    const event = await connector.parse({
      rawBody,
      verified: verification.value,
    });
    expect(event.kind).toBe("order_upserted");
    if (event.kind !== "order_upserted") return;
    expect(event.occurredAt).toBe("2026-11-01T10:00:00.000Z");
    expect(event.order.externalOrderId).toBe("1001");
    expect(event.order.totalAmountCents).toBe(12050);
    expect(event.order.shippingAddress.countryCode).toBe("GB");
    expect(event.order.items).toEqual([
      {
        sku: "PUNCH-1",
        title: "Punch card",
        quantity: 2,
        unitPriceCents: 6025,
      },
    ]);
  });

  test("translates a cancellation", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
      now: () => NOW,
    });
    const rawBody = JSON.stringify({
      ...JSON.parse(orderBody()),
      cancelled_at: "2026-11-03T00:00:00.000Z",
      cancel_reason: "customer",
    });
    const verification = await connector.verify({
      rawBody,
      headers: headers(await sign(rawBody), "orders/cancelled"),
    });
    if (!verification.ok) throw new Error("expected verification");

    expect(
      await connector.parse({ rawBody, verified: verification.value }),
    ).toEqual({
      kind: "order_cancelled",
      externalOrderId: "1001",
      reason: "customer",
      occurredAt: "2026-11-03T00:00:00.000Z",
    });
  });

  test("unknown topics are acknowledged but ignored", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
      now: () => NOW,
    });
    const event = await connector.parse({
      rawBody: "{}",
      verified: {
        provider: "shopify",
        externalId: "demo.myshopify.com",
        deliveryId: "delivery-2",
        eventId: null,
        topic: "customers/create",
      },
    });
    expect(event).toEqual({ kind: "ignored", topic: "customers/create" });
  });
});
