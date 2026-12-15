import { describe, expect, test } from "bun:test";
import {
  ChannelParamsSchema,
  IngestOrdersRequestSchema,
  PageQuerySchema,
  ResolveExceptionRequestSchema,
  WmsEventPayloadSchema,
  AllocateOrderRequestSchema,
  CreateWarehouseRequestSchema,
  ShippoWebhookPayloadSchema,
  ShippingPreferenceSchema,
  WebhookAckSchema,
} from "..";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const ORDER_ID = "00000000-0000-4000-8000-000000000002";

const address = {
  name: "Ada Lovelace",
  line1: "1 Analytical Engine Way",
  line2: null,
  city: "London",
  region: null,
  postalCode: "N1 1AA",
  countryCode: "gb",
  phone: null,
  email: null,
};

const order = {
  externalOrderId: "order-1001",
  customerName: "Ada Lovelace",
  customerEmail: "ada@example.com",
  shippingAddress: address,
  currency: "gbp",
  totalAmountCents: 12_500,
  warehouseId: null,
  items: [
    {
      sku: "WIDGET-1",
      title: "Widget",
      quantity: 2,
      unitPriceCents: 6_250,
    },
  ],
};

describe("v1 contracts", () => {
  test("page query applies safe defaults and bounds", () => {
    expect(PageQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(PageQuerySchema.parse({ limit: "10", offset: "2" })).toEqual({
      limit: 10,
      offset: 2,
    });
    expect(PageQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(PageQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
  });

  test("channel params require organization and channel uuids", () => {
    const ok = ChannelParamsSchema.safeParse({
      organizationId: ORG_ID,
      channelId: "00000000-0000-4000-8000-000000000003",
    });
    expect(ok.success).toBe(true);
    expect(
      ChannelParamsSchema.safeParse({
        organizationId: "not-a-uuid",
        channelId: "00000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(false);
  });

  test("order intake normalizes currency and address country", () => {
    const parsed = IngestOrdersRequestSchema.parse({
      organizationId: ORG_ID,
      orders: [order],
    });
    expect(parsed.source).toBe("api");
    expect(parsed.submitToWms).toBe(true);
    expect(parsed.orders[0]?.currency).toBe("GBP");
    expect(parsed.orders[0]?.shippingAddress.countryCode).toBe("GB");
    expect(parsed.orders[0]?.warehouseId).toBeNull();
  });

  test("order intake rejects empty items and unknown fields", () => {
    expect(
      IngestOrdersRequestSchema.safeParse({
        organizationId: ORG_ID,
        orders: [{ ...order, items: [] }],
      }).success,
    ).toBe(false);
    expect(
      IngestOrdersRequestSchema.safeParse({
        organizationId: ORG_ID,
        orders: [order],
        extra: true,
      }).success,
    ).toBe(false);
  });

  test("WMS events are type-checked per lifecycle event", () => {
    expect(
      WmsEventPayloadSchema.parse({
        eventId: "wms-event-1",
        organizationId: ORG_ID,
        orderId: ORDER_ID,
        type: "accepted",
        occurredAt: "2026-12-11T10:00:00.000Z",
      }).type,
    ).toBe("accepted");
    expect(
      WmsEventPayloadSchema.parse({
        eventId: "wms-event-2",
        organizationId: ORG_ID,
        orderId: ORDER_ID,
        type: "shipped",
        occurredAt: "2026-12-11T10:00:00.000Z",
        carrier: "DHL",
        trackingNumber: "TRACK1",
      }).type,
    ).toBe("shipped");
    expect(
      WmsEventPayloadSchema.safeParse({
        eventId: "wms-event-3",
        organizationId: ORG_ID,
        orderId: ORDER_ID,
        type: "invented",
        occurredAt: "2026-12-11T10:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  test("exception resolution only accepts terminal states", () => {
    expect(
      ResolveExceptionRequestSchema.parse({
        organizationId: ORG_ID,
        status: "resolved",
      }),
    ).toEqual({ organizationId: ORG_ID, status: "resolved" });
    expect(
      ResolveExceptionRequestSchema.safeParse({
        organizationId: ORG_ID,
        status: "open",
      }).success,
    ).toBe(false);
  });

  test("webhook ack only accepts terminal statuses", () => {
    expect(
      WebhookAckSchema.parse({
        data: { status: "processed", deliveryId: "d1" },
      }),
    ).toEqual({ data: { status: "processed", deliveryId: "d1" } });
    expect(
      WebhookAckSchema.safeParse({
        data: { status: "processing", deliveryId: "d1" },
      }).success,
    ).toBe(false);
  });
});

describe("fulfillment pipeline contracts", () => {
  test("allocate requests require a valid organization id", () => {
    expect(() => AllocateOrderRequestSchema.parse({})).toThrow();
    expect(
      AllocateOrderRequestSchema.safeParse({
        organizationId: ORG_ID,
      }).success,
    ).toBe(true);
  });

  test("warehouse intake validates the shipping address", () => {
    const parsed = CreateWarehouseRequestSchema.safeParse({
      name: "Main warehouse",
      address,
    });
    expect(parsed.success).toBe(true);

    expect(
      CreateWarehouseRequestSchema.safeParse({
        name: "Main warehouse",
        address: { ...address, countryCode: "GBB" },
      }).success,
    ).toBe(false);
  });

  test("shipping preference accepts the configured options", () => {
    expect(ShippingPreferenceSchema.safeParse("cheapest").success).toBe(true);
    expect(ShippingPreferenceSchema.safeParse("fastest").success).toBe(true);
    expect(ShippingPreferenceSchema.safeParse("balanced").success).toBe(true);
    expect(ShippingPreferenceSchema.safeParse("soon").success).toBe(false);
  });

  test("shippo webhook payloads tolerate unknown fields", () => {
    expect(
      ShippoWebhookPayloadSchema.safeParse({
        event: "track_updated",
        data: { tracking_number: "T1", carrier: "usps", extra: true },
      }).success,
    ).toBe(true);
    expect(
      ShippoWebhookPayloadSchema.safeParse({
        data: { carrier: "usps" },
      }).success,
    ).toBe(true);
  });
});
