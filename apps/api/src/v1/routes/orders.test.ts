import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  createAllocateOrder,
  createCancelOrder,
  createGetOrder,
  createIngestOrders,
  createListExceptions,
  createListOrders,
  createResolveException,
  createSubmitOrder,
} from "@repo/application/v1";
import {
  createCapturingLogger,
  createFakeExceptionRepository,
  createFakeNotificationSender,
  createFakeOrderRepository,
  createFakeOrganizationRepository,
  createFakeShippingProvider,
  createFakeWms,
  createFakeWmsEventRepository,
  createFakeWarehouseRepository,
  createFakeWebhookEventRepository,
  createFixedClock,
} from "@repo/application/testing";
import type { AppEnv } from "../../lib/types";
import { onError } from "../../lib/errors";
import { createV1Router } from "../router";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const TOKEN = "0123456789abcdef";
const NOW = new Date("2026-11-02T00:00:00.000Z");

async function createTestApp() {
  const organizations = createFakeOrganizationRepository();
  organizations.organizations.set(ORG_ID, {
    id: ORG_ID,
    name: "Acme",
    slug: "acme",
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });

  const orders = createFakeOrderRepository();
  const exceptions = createFakeExceptionRepository();
  const warehouses = createFakeWarehouseRepository();
  const notifications = createFakeNotificationSender();
  const clock = createFixedClock(NOW);
  const logger = createCapturingLogger();
  const wms = createFakeWms();
  const submitOrder = createSubmitOrder({
    orders,
    exceptions,
    wms,
    clock,
    logger,
    defaultWarehouseId: "mock-warehouse",
  });
  const cancelOrder = createCancelOrder({
    orders,
    exceptions,
    wms,
    clock,
    logger,
  });
  const allocateOrder = createAllocateOrder({
    orders,
    warehouses,
    wms,
    distances: null,
    clock,
    logger,
  });
  const ingestOrders = createIngestOrders({
    organizations,
    orders,
    exceptions,
    warehouses,
    wms,
    distances: null,
    allocateOrder,
    submitOrder,
    clock,
    logger,
    defaultWarehouseId: "mock-warehouse",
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
        env: { WMS_WAREHOUSE_ID: "mock-warehouse" },
        logger,
        useCases: {
          ingestOrders,
          submitOrder,
          cancelOrder,
          applyWmsEvent: async () => ({ kind: "not_found" }),
          applyOrderWebhook: async () => ({ kind: "ignored" }),
          listOrders: createListOrders({ orders }),
          getOrder: createGetOrder({ orders }),
          listExceptions: createListExceptions({ exceptions }),
          resolveException: createResolveException({
            exceptions,
            clock,
            logger,
          }),
        },
        shopifyWebhooks: null,
        tiktokWebhooks: null,
        wmsWebhooks: null,
        wmsEvents: createFakeWmsEventRepository(),
        webhookEvents: createFakeWebhookEventRepository(),
      } as never,
    );
    await next();
  });
  app.route("/v1", createV1Router());
  app.onError(onError);

  return { app, orders, wms };
}

const body = {
  organizationId: ORG_ID,
  source: "api",
  submitToWms: true,
  orders: [
    {
      externalOrderId: "order-1",
      customerName: "Ada Lovelace",
      customerEmail: "ada@example.com",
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
      items: [
        {
          sku: "PUNCH-1",
          title: "Punch card",
          quantity: 2,
          unitPriceCents: 6025,
        },
      ],
    },
  ],
};

describe("order routes", () => {
  test("rejects an unauthenticated request", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/v1/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(401);
  });

  test("ingests and submits an order", async () => {
    const { app, wms } = await createTestApp();
    const response = await app.request("/v1/orders", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(201);
    const json = (await response.json()) as {
      data: { results: { kind: string; order: { status: string } }[] };
    };
    expect(json.data.results[0]?.kind).toBe("created");
    expect(json.data.results[0]?.order.status).toBe("submitted");
    expect(wms.submitted).toHaveLength(1);
  });

  test("rejects an unauthenticated allocation request", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/v1/orders/order_1/allocate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: ORG_ID }),
    });
    expect(response.status).toBe(401);
  });

  test("rejects an invalid intake body", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/v1/orders", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ organizationId: ORG_ID, orders: [] }),
    });
    expect(response.status).toBe(422);
  });
});
