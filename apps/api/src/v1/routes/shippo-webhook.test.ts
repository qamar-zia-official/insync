import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { createApplyTrackingWebhook } from "@repo/application/v1";
import {
  createCapturingLogger,
  createFakeOrderRepository,
  createFakeShippingProvider,
  createFixedClock,
} from "@repo/application/testing";
import type { AppEnv } from "../../lib/types";
import { createV1Router } from "../router";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const TOKEN = "0123456789abcdef";
const NOW = new Date("2026-11-02T00:00:00.000Z");

async function createTestApp() {
  const orders = createFakeOrderRepository();
  const clock = createFixedClock(NOW);
  const logger = createCapturingLogger();
  const shipping = createFakeShippingProvider([], {
    async fetchTracking() {
      return "in_transit" as const;
    },
  });

  const { createApplyTrackingUpdate } = await import(
    "@repo/application/v1"
  );
  const applyTrackingUpdate = createApplyTrackingUpdate({
    orders,
    shipping,
    notifications: { async send() {} },
    notifyEmail: null,
    clock,
    logger,
  });
  const applyTrackingWebhook = createApplyTrackingWebhook({
    orders,
    applyTrackingUpdate,
    clock,
    logger,
  });

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("requestId", "test-request");
    c.set("env", {
      NODE_ENV: "test",
      OPERATOR_API_TOKEN: TOKEN,
    } as never);
    c.set(
      "container",
      {
        env: {},
        logger,
        useCases: {
          applyTrackingWebhook,
        },
      } as never,
    );
    await next();
  });
  app.route("/v1", createV1Router());
  app.onError((error, c) => c.json({ error: { message: error.message } }, 500));

  return { app, orders };
}

describe("shippo tracking webhook", () => {
  test("acknowledges unknown tracking numbers as ignored", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/v1/webhooks/shippo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        data: { tracking_number: "UNKNOWN", carrier: "usps" },
      }),
    });

    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      data: { status: string; deliveryId: string };
    };
    expect(json.data.status).toBe("ignored");
    expect(json.data.deliveryId).toBe("UNKNOWN");
  });

  test("acknowledges payloads without a tracking number as ignored", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/v1/webhooks/shippo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: {} }),
    });

    expect(response.status).toBe(200);
    const json = (await response.json()) as { data: { status: string } };
    expect(json.data.status).toBe("ignored");
  });
});
