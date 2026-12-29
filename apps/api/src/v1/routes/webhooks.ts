import { Hono } from "hono";
import { ShippoWebhookPayloadSchema } from "@repo/contracts";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";

export function createWebhookRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/shopify", async (c) => {
    const container = c.get("container");
    const rawBody = await c.req.text();
    const verification = await container.shopifyWebhooks.verify({
      rawBody,
      headers: {
        "x-shopify-hmac-sha256": c.req.header("x-shopify-hmac-sha256"),
        "x-shopify-topic": c.req.header("x-shopify-topic"),
        "x-shopify-shop-domain": c.req.header("x-shopify-shop-domain"),
        "x-shopify-webhook-id": c.req.header("x-shopify-webhook-id"),
        "x-shopify-event-id": c.req.header("x-shopify-event-id"),
      },
    });

    if (!verification.ok) {
      throw new AppError("unauthenticated", {
        context: { reason: verification.reason },
      });
    }

    const event = await container.shopifyWebhooks.parse({
      rawBody,
      verified: verification.value,
    });

    const outcome = await container.useCases.applyOrderWebhook({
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
        status:
          outcome.kind === "applied" || outcome.kind === "unknown_order"
            ? "processed"
            : outcome.kind,
        deliveryId: verification.value.deliveryId,
      },
    });
  });

  app.post("/wms", async (c) => {
    const container = c.get("container");
    const rawBody = await c.req.text();
    const verification = await container.wmsWebhooks.verify({
      rawBody,
      headers: { "x-wms-signature": c.req.header("x-wms-signature") },
    });
    if (!verification.ok) {
      throw new AppError("unauthenticated", {
        context: { reason: verification.reason },
      });
    }

    const payload = verification.value;
    const outcome = await container.useCases.applyWmsEvent({
      organizationId: payload.organizationId,
      orderId: payload.orderId,
      eventId: payload.eventId,
      type: payload.type,
      occurredAt: payload.occurredAt,
      wmsOrderId: payload.wmsOrderId ?? null,
      carrier: "carrier" in payload ? (payload.carrier ?? null) : null,
      service: "service" in payload ? (payload.service ?? null) : null,
      trackingNumber:
        "trackingNumber" in payload ? (payload.trackingNumber ?? null) : null,
      trackingUrl:
        "trackingUrl" in payload ? (payload.trackingUrl ?? null) : null,
      reason: "reason" in payload ? (payload.reason ?? null) : null,
      traceId: c.get("requestId"),
    });

    const status =
      outcome.kind === "applied"
        ? "processed"
        : outcome.kind === "duplicate"
          ? "duplicate"
          : "ignored";

    return c.json({ data: { status, deliveryId: payload.eventId } });
  });

  app.post("/shippo", async (c) => {
    const container = c.get("container");
    const rawBody = await c.req.text();

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new AppError("validation_failed", {
        context: { provider: "shippo", reason: "invalid_json" },
      });
    }
    const parsed = ShippoWebhookPayloadSchema.safeParse(json);
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { provider: "shippo", reason: "invalid_payload" },
      });
    }

    const trackingNumber =
      parsed.data.data?.tracking_number ?? parsed.data.tracking_number;
    if (!trackingNumber) {
      return c.json({ data: { status: "ignored", deliveryId: "unknown" } });
    }

    // Shippo does not sign tracking webhooks. The body only tells us which
    // tracking number to re-check; the status is re-fetched from the Shippo
    // API inside the use case, so an untrusted body can never set state.
    const outcome = await container.useCases.applyTrackingWebhook({
      trackingNumber,
      traceId: c.get("requestId"),
    });

    const status =
      outcome.kind === "applied" || outcome.kind === "unchanged"
        ? "processed"
        : "ignored";
    return c.json({ data: { status, deliveryId: trackingNumber } });
  });

  return app;
}
