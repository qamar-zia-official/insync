import { Hono } from "hono";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";

export function createWebhookRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/shopify", async (c) => {
    const container = c.get("container");
    const rawBody = await c.req.text();
    const headers: Record<string, string | undefined> = {
      "x-shopify-hmac-sha256": c.req.header("x-shopify-hmac-sha256"),
      "x-shopify-topic": c.req.header("x-shopify-topic"),
      "x-shopify-shop-domain": c.req.header("x-shopify-shop-domain"),
      "x-shopify-webhook-id": c.req.header("x-shopify-webhook-id"),
      "x-shopify-event-id": c.req.header("x-shopify-event-id"),
    };

    const verification = await container.shopifyWebhooks.verify({
      rawBody,
      headers,
    });
    if (!verification.ok) {
      throw new AppError("unauthenticated", {
        context: { reason: verification.reason },
      });
    }

    const event = container.shopifyWebhooks.parse({
      rawBody,
      verified: verification.value,
    });
    const outcome = await container.useCases.applyInventoryWebhook({
      provider: verification.value.provider,
      externalId: verification.value.externalId,
      deliveryId: verification.value.deliveryId,
      eventId: verification.value.eventId,
      topic: verification.value.topic,
      event,
      traceId: c.get("requestId"),
    });

    if (outcome.kind === "unknown_channel") {
      throw new AppError("not_found", {
        context: {
          provider: verification.value.provider,
          externalId: verification.value.externalId,
        },
      });
    }

    return c.json({
      data: {
        status: outcome.kind === "applied" ? "processed" : outcome.kind,
        deliveryId: verification.value.deliveryId,
      },
    });
  });

  return app;
}
