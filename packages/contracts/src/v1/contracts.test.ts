import { describe, expect, test } from "bun:test";
import {
  AdjustInventoryLevelRequestSchema,
  PageQuerySchema,
  ChannelParamsSchema,
  SyncInventoryRequestSchema,
  WebhookAckSchema,
} from "..";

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
      organizationId: "00000000-0000-4000-8000-000000000001",
      channelId: "00000000-0000-4000-8000-000000000002",
    });
    expect(ok.success).toBe(true);
    expect(
      ChannelParamsSchema.safeParse({
        organizationId: "not-a-uuid",
        channelId: "00000000-0000-4000-8000-000000000002",
      }).success,
    ).toBe(false);
  });

  test("sync request cannot be triggered as a webhook", () => {
    expect(SyncInventoryRequestSchema.parse({ trigger: "manual" })).toEqual({
      trigger: "manual",
    });
    expect(
      SyncInventoryRequestSchema.safeParse({ trigger: "webhook" }).success,
    ).toBe(false);
    expect(
      SyncInventoryRequestSchema.safeParse({ trigger: "manual", extra: 1 })
        .success,
    ).toBe(false);
  });

  test("adjustment requires an integer and a known reason", () => {
    const base = {
      available: 5,
      reason: "correction" as const,
    };
    expect(AdjustInventoryLevelRequestSchema.parse(base)).toEqual(base);
    expect(
      AdjustInventoryLevelRequestSchema.safeParse({
        ...base,
        available: 5.5,
      }).success,
    ).toBe(false);
    expect(
      AdjustInventoryLevelRequestSchema.safeParse({
        ...base,
        reason: "invented",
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
