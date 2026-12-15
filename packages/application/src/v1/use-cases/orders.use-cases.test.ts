import { describe, expect, test } from "bun:test";
import type { DistanceService } from "../../v1/ports/distance-service.port";
import {
  createCapturingLogger,
  createFakeChannelRepository,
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
  type FakeShippingQuote,
} from "../../testing";
import { createAllocateOrder } from "./allocate-order.use-case";
import { createApplyOrderWebhook } from "./apply-order-webhook.use-case";
import { createApplyTrackingUpdate } from "./apply-tracking-update.use-case";
import { createApplyWmsEvent } from "./apply-wms-event.use-case";
import { createCancelOrder } from "./cancel-order.use-case";
import { createIngestOrders } from "./ingest-orders.use-case";
import { createSelectShipment } from "./select-shipment.use-case";
import { createSubmitOrder } from "./submit-order.use-case";

const NOW = new Date("2026-11-02T00:00:00.000Z");

const address = {
  name: "Ada Lovelace",
  line1: "1 Analytical Engine Way",
  line2: null,
  city: "London",
  region: null,
  postalCode: "N1 1AA",
  countryCode: "GB",
  phone: null,
  email: null,
};

function draft(externalOrderId = "order-1") {
  return {
    externalOrderId,
    customerName: "Ada Lovelace",
    customerEmail: "ada@example.com",
    shippingAddress: address,
    currency: "GBP",
    totalAmountCents: 12050,
    warehouseId: null,
    items: [
      {
        sku: "SKU-A",
        title: "Widget",
        quantity: 1,
        unitPriceCents: 6025,
      },
      {
        sku: "SKU-B",
        title: "Cog",
        quantity: 1,
        unitPriceCents: 6025,
      },
    ],
  };
}

function fakeDistances(kmByName: Record<string, number>): DistanceService {
  return {
    async distance(input) {
      return { km: kmByName[input.origin.name] ?? 100 };
    },
  };
}

async function setup() {
  const organizations = createFakeOrganizationRepository();
  const organization = await organizations.create({
    name: "Acme",
    slug: "acme",
  });
  const orders = createFakeOrderRepository();
  const exceptions = createFakeExceptionRepository();
  const wmsEvents = createFakeWmsEventRepository();
  const webhookEvents = createFakeWebhookEventRepository();
  const channels = createFakeChannelRepository();
  const warehouses = createFakeWarehouseRepository();
  const notifications = createFakeNotificationSender();
  const channel = await channels.upsert({
    organizationId: organization.id,
    provider: "shopify",
    externalId: "acme.myshopify.com",
    name: "Acme",
    status: "active",
    installedAt: NOW.toISOString(),
    uninstalledAt: null,
  });
  const wms = createFakeWms();
  const shipping = createFakeShippingProvider([
    {
      rateId: "rate_cheap",
      carrier: "USPS",
      service: "Ground",
      amountCents: 500,
      currency: "USD",
      estimatedDays: 7,
    },
    {
      rateId: "rate_fast",
      carrier: "UPS",
      service: "Next Day",
      amountCents: 2500,
      currency: "USD",
      estimatedDays: 1,
    },
  ]);
  const distances: DistanceService | null = null;
  const clock = createFixedClock(NOW);
  const logger = createCapturingLogger();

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
    distances,
    clock,
    logger,
  });
  const ingestOrders = createIngestOrders({
    organizations,
    orders,
    exceptions,
    warehouses,
    wms,
    distances,
    allocateOrder,
    submitOrder,
    clock,
    logger,
    defaultWarehouseId: "mock-warehouse",
  });
  const selectShipment = createSelectShipment({
    orders,
    warehouses,
    shipping,
    notifications,
    notifyEmail: "ops@example.com",
    clock,
    logger,
    preferenceWeightPerDayCents: 1000,
  });
  const applyWmsEvent = createApplyWmsEvent({
    orders,
    exceptions,
    wmsEvents,
    selectShipment,
    notifications,
    notifyEmail: "ops@example.com",
    clock,
    logger,
  });
  const applyTrackingUpdate = createApplyTrackingUpdate({
    orders,
    shipping,
    notifications,
    notifyEmail: "ops@example.com",
    clock,
    logger,
  });
  const applyOrderWebhook = createApplyOrderWebhook({
    channels,
    orders,
    exceptions,
    webhookEvents,
    ingestOrders,
    cancelOrder,
    clock,
    logger,
  });

  return {
    organization,
    channel,
    organizations,
    orders,
    exceptions,
    wmsEvents,
    webhookEvents,
    channels,
    warehouses,
    wms,
    shipping,
    notifications,
    clock,
    logger,
    submitOrder,
    cancelOrder,
    allocateOrder,
    ingestOrders,
    selectShipment,
    applyWmsEvent,
    applyTrackingUpdate,
    applyOrderWebhook,
  };
}

async function ingestOne(
  ctx: Awaited<ReturnType<typeof setup>>,
  overrides: Partial<Parameters<typeof ctx.ingestOrders>[0]> = {},
) {
  const outcome = await ctx.ingestOrders({
    organizationId: ctx.organization.id,
    source: "api",
    channelId: null,
    submitToWms: true,
    warehouseId: null,
    shippingPreference: null,
    orders: [draft()],
    actor: "operator",
    ...overrides,
  });
  if (outcome.kind !== "ingested") throw new Error("expected ingested");
  return outcome.results[0]!;
}

async function driveToPacked(ctx: Awaited<ReturnType<typeof setup>>) {
  const ingested = await ingestOne(ctx);
  const orderId = ingested.order.id;
  for (const type of ["accepted", "picking", "packed"] as const) {
    await ctx.applyWmsEvent({
      organizationId: ctx.organization.id,
      orderId,
      eventId: `evt-${type}`,
      type,
      occurredAt: NOW.toISOString(),
      wmsOrderId: null,
      carrier: null,
      service: null,
      trackingNumber: null,
      trackingUrl: null,
      reason: null,
      traceId: "trace",
    });
  }
  return orderId;
}

describe("order allocation", () => {
  test("prefers a single warehouse that can fulfill the whole order", async () => {
    const ctx = await setup();
    const warehouse = await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    const ingested = await ingestOne(ctx);

    expect(ingested.order.status).toBe("submitted");
    expect(ingested.order.fulfillmentPlan?.groups).toEqual([
      {
        index: 0,
        warehouseId: warehouse.id,
        items: [
          { sku: "SKU-A", quantity: 1 },
          { sku: "SKU-B", quantity: 1 },
        ],
        wmsOrderId: ingested.order.wmsOrderId,
      },
    ]);
    expect(ctx.wms.submitted).toHaveLength(1);
  });

  test("splits the order across warehouses when no single one suffices", async () => {
    const ctx = await setup();
    const near = await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Near",
      address: { ...address, name: "Near" },
    });
    const far = await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Far",
      address: { ...address, name: "Far" },
    });
    ctx.wms.stock.set(near.id, new Map([["SKU-A", 1], ["SKU-B", 0]]));
    ctx.wms.stock.set(far.id, new Map([["SKU-A", 0], ["SKU-B", 1]]));

    const distances = fakeDistances({ Near: 5, Far: 20 });
    const allocateOrder = createAllocateOrder({
      orders: ctx.orders,
      warehouses: ctx.warehouses,
      wms: ctx.wms,
      distances,
      clock: ctx.clock,
      logger: ctx.logger,
    });
    const ingest = createIngestOrders({
      organizations: ctx.organizations,
      orders: ctx.orders,
      exceptions: ctx.exceptions,
      warehouses: ctx.warehouses,
      wms: ctx.wms,
      distances,
      allocateOrder,
      submitOrder: ctx.submitOrder,
      clock: ctx.clock,
      logger: ctx.logger,
      defaultWarehouseId: "mock-warehouse",
    });

    const outcome = await ingest({
      organizationId: ctx.organization.id,
      source: "api",
      channelId: null,
      submitToWms: true,
      warehouseId: null,
      shippingPreference: null,
      orders: [draft()],
      actor: "operator",
    });
    if (outcome.kind !== "ingested") throw new Error("expected ingested");

    const groups = outcome.results[0]!.order.fulfillmentPlan?.groups ?? [];
    expect(groups).toHaveLength(2);
    expect(groups[0]?.warehouseId).toBe(near.id);
    expect(groups[0]?.items).toEqual([{ sku: "SKU-A", quantity: 1 }]);
    expect(groups[1]?.warehouseId).toBe(far.id);
    expect(groups[1]?.items).toEqual([{ sku: "SKU-B", quantity: 1 }]);
    expect(ctx.wms.submitted).toHaveLength(2);
    expect(outcome.results[0]!.order.status).toBe("submitted");
    expect(ctx.wms.submitted[0]?.warehouseId).toBe(near.id);
    expect(ctx.wms.submitted[1]?.warehouseId).toBe(far.id);
  });

  test("fails the order when stock is insufficient everywhere", async () => {
    const ctx = await setup();
    const warehouse = await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    ctx.wms.stock.set(warehouse.id, new Map([["SKU-A", 0], ["SKU-B", 0]]));

    const ingested = await ingestOne(ctx);
    expect(ingested.order.status).toBe("received");
    expect(ingested.submission?.kind).toBe("failed");
    expect(ingested.submission?.message).toBe("insufficient_stock");
    expect(ctx.wms.submitted).toHaveLength(0);
    expect([...ctx.exceptions.exceptions.values()][0]?.type).toBe(
      "allocation_failed",
    );
  });

  test("falls back to the default warehouse when no warehouses are configured", async () => {
    const ctx = await setup();
    const ingested = await ingestOne(ctx);
    expect(ingested.order.status).toBe("submitted");
    expect(ingested.order.fulfillmentPlan).toBeNull();
    expect(ctx.wms.submitted[0]?.warehouseId).toBe("mock-warehouse");
  });
});

describe("shipment selection", () => {
  test("purchases the cheapest label on packed and notifies", async () => {
    const ctx = await setup();
    await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    const ingested = await ingestOne(ctx, { shippingPreference: "cheapest" });
    const orderId = ingested.order.id;
    for (const type of ["accepted", "picking", "packed"] as const) {
      await ctx.applyWmsEvent({
        organizationId: ctx.organization.id,
        orderId,
        eventId: `evt-${type}`,
        type,
        occurredAt: NOW.toISOString(),
        wmsOrderId: null,
        carrier: null,
        service: null,
        trackingNumber: null,
        trackingUrl: null,
        reason: null,
        traceId: "trace",
      });
    }

    const shipment = ctx.orders.shipments.get(orderId);
    expect(shipment?.status).toBe("label_created");
    expect(shipment?.carrier).toBe("USPS");
    expect(shipment?.trackingNumber).toBe("TRACK_1");
    expect(ctx.shipping.purchased[0]?.rateId).toBe("rate_cheap");
    expect(ctx.notifications.sent[0]?.subject).toContain("ready to ship");
  });

  test("selects the fastest rate by preference", async () => {
    const ctx = await setup();
    await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    const ingested = await ingestOne(ctx, { shippingPreference: "fastest" });
    const orderId = ingested.order.id;
    for (const type of ["accepted", "picking", "packed"] as const) {
      await ctx.applyWmsEvent({
        organizationId: ctx.organization.id,
        orderId,
        eventId: `evt-${type}`,
        type,
        occurredAt: NOW.toISOString(),
        wmsOrderId: null,
        carrier: null,
        service: null,
        trackingNumber: null,
        trackingUrl: null,
        reason: null,
        traceId: "trace",
      });
    }

    expect(ctx.shipping.purchased[0]?.rateId).toBe("rate_fast");
  });

  test("does not repurchase when tracking already exists", async () => {
    const ctx = await setup();
    await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    const orderId = await driveToPacked(ctx);

    const outcome = await ctx.selectShipment({
      organizationId: ctx.organization.id,
      orderId,
      preference: "cheapest",
    });
    expect(outcome.kind).toBe("skipped");
    expect(ctx.shipping.purchased).toHaveLength(1);
  });
});

describe("tracking updates", () => {
  test("marks the order delivered from the carrier tracking event", async () => {
    const ctx = await setup();
    const trackingSequence: ("in_transit" | "delivered")[] = ["delivered"];
    const trackingProvider = createFakeShippingProvider(
      [],
      {
        async fetchTracking() {
          return trackingSequence.shift() ?? "delivered";
        },
      },
    );
    const applyTracking = createApplyTrackingUpdate({
      orders: ctx.orders,
      shipping: trackingProvider,
      notifications: ctx.notifications,
      notifyEmail: "ops@example.com",
      clock: ctx.clock,
      logger: ctx.logger,
    });
    await ctx.warehouses.create({
      organizationId: ctx.organization.id,
      name: "Main",
      address: address,
    });
    const orderId = await driveToPacked(ctx);
    const shipped = await ctx.applyWmsEvent({
      organizationId: ctx.organization.id,
      orderId,
      eventId: "evt-shipped",
      type: "shipped",
      occurredAt: NOW.toISOString(),
      wmsOrderId: null,
      carrier: "USPS",
      service: "Ground",
      trackingNumber: "WMS_TRACK",
      trackingUrl: null,
      reason: null,
      traceId: "trace",
    });
    expect(shipped.kind).toBe("applied");

    const outcome = await applyTracking({
      organizationId: ctx.organization.id,
      orderId,
      trackingNumber: "WMS_TRACK",
    });
    if (outcome.kind !== "updated") throw new Error("expected updated");
    expect(outcome.status).toBe("delivered");
    expect(outcome.order.status).toBe("delivered");
    expect(ctx.notifications.sent.some((mail) => mail.subject.includes("delivered"))).toBe(true);
  });

  test("ignores tracking for an unknown tracking number", async () => {
    const ctx = await setup();
    const outcome = await ctx.applyTrackingUpdate({
      organizationId: ctx.organization.id,
      orderId: "missing",
      trackingNumber: "UNKNOWN",
    });
    expect(outcome.kind).toBe("not_found");
  });
});

describe("order webhooks", () => {
  test("ingests a Shopify order and deduplicates the delivery", async () => {
    const ctx = await setup();
    const input = {
      provider: "shopify" as const,
      externalId: ctx.channel.externalId,
      deliveryId: "delivery-1",
      eventId: null,
      topic: "orders/create",
      event: {
        kind: "order_upserted" as const,
        order: draft(),
        occurredAt: NOW.toISOString(),
      },
      traceId: "trace",
    };

    expect(await ctx.applyOrderWebhook(input)).toEqual({ kind: "applied" });
    expect(await ctx.applyOrderWebhook(input)).toEqual({ kind: "duplicate" });

    const order = await ctx.orders.findByExternalId(
      ctx.organization.id,
      "shopify",
      "order-1",
    );
    expect(order?.status).toBe("submitted");
    expect(order?.channelId).toBe(ctx.channel.id);
  });

  test("records an exception for a cancellation of an unknown order", async () => {
    const ctx = await setup();
    const outcome = await ctx.applyOrderWebhook({
      provider: "shopify",
      externalId: ctx.channel.externalId,
      deliveryId: "delivery-2",
      eventId: null,
      topic: "orders/cancelled",
      event: {
        kind: "order_cancelled",
        externalOrderId: "missing",
        reason: "customer",
        occurredAt: NOW.toISOString(),
      },
      traceId: "trace",
    });

    expect(outcome).toEqual({ kind: "unknown_order" });
    expect([...ctx.exceptions.exceptions.values()][0]?.type).toBe(
      "unknown_order",
    );
  });
});
