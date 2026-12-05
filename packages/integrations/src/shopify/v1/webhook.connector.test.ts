import { describe, expect, test } from "bun:test";
import { createShopifyWebhookConnector } from "./webhook.connector";

const SECRET = "test-webhook-secret";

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

function headers(signature: string): Record<string, string> {
  return {
    "x-shopify-hmac-sha256": signature,
    "x-shopify-topic": "inventory_levels/update",
    "x-shopify-shop-domain": "Demo.myshopify.com",
    "x-shopify-webhook-id": "delivery-1",
    "x-shopify-event-id": "event-1",
  };
}

describe("Shopify webhook connector", () => {
  test("verifies an authentic body over the raw bytes", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
    });
    const rawBody = JSON.stringify({ ping: true });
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
    });
    const signature = await sign(JSON.stringify({ ping: true }));
    const verification = await connector.verify({
      rawBody: JSON.stringify({ ping: false }),
      headers: headers(signature),
    });

    expect(verification).toEqual({
      ok: false,
      reason: "invalid_signature",
    });
  });

  test("translates a level update into a neutral event", async () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
    });
    const rawBody = JSON.stringify({
      inventory_item_id: 300,
      location_id: 400,
      available: 7,
      updated_at: "2026-11-02T00:00:00.000Z",
    });
    const verification = await connector.verify({
      rawBody,
      headers: headers(await sign(rawBody)),
    });
    if (!verification.ok) throw new Error("expected verification");

    expect(
      connector.parse({ rawBody, verified: verification.value }),
    ).toEqual({
      kind: "inventory_level_updated",
      inventoryItemExternalId: "300",
      locationExternalId: "400",
      available: 7,
      updatedAt: "2026-11-02T00:00:00.000Z",
    });
  });

  test("unknown topics are acknowledged but ignored", () => {
    const connector = createShopifyWebhookConnector({
      webhookSecret: SECRET,
    });
    const event = connector.parse({
      rawBody: "{}",
      verified: {
        provider: "shopify",
        externalId: "demo.myshopify.com",
        deliveryId: "delivery-2",
        eventId: null,
        topic: "orders/create",
      },
    });
    expect(event).toEqual({ kind: "ignored", topic: "orders/create" });
  });
});
