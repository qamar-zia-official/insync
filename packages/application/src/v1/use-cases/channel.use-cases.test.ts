import { describe, expect, test } from "bun:test";
import {
  createCapturingLogger,
  createFakeChannelRepository,
  createFakeInventoryRepository,
  createFakeOrganizationRepository,
  createFakeWebhookEventRepository,
  createFixedClock,
} from "../../testing";
import { createApplyInventoryWebhook } from "./apply-inventory-webhook.use-case";
import { createConnectChannel } from "./connect-channel.use-case";
import { createCreateOrganization } from "./create-organization.use-case";

describe("createOrganization", () => {
  test("normalizes the slug and rejects an existing one", async () => {
    const organizations = createFakeOrganizationRepository();
    const create = createCreateOrganization({
      organizations,
      logger: createCapturingLogger(),
    });

    const first = await create({ name: " Acme ", slug: "acme" });
    expect(first.kind).toBe("created");
    if (first.kind === "created") {
      expect(first.organization.slug).toBe("acme");
      expect(first.organization.name).toBe("Acme");
    }

    const second = await create({ name: "Other", slug: "ACME" });
    expect(second).toEqual({ kind: "slug_taken" });
  });
});

describe("connectChannel", () => {
  test("stores the channel under its organization and saves credentials", async () => {
    const channels = createFakeChannelRepository();
    const connect = createConnectChannel({
      channels,
      logger: createCapturingLogger(),
    });

    const outcome = await connect({
      organizationId: "org_1",
      provider: "shopify",
      externalId: "demo.myshopify.com",
      name: "Demo",
      credentials: {
        accessToken: "token",
        scope: "read_products",
        refreshToken: null,
        expiresAt: null,
      },
      at: "2026-11-01T00:00:00.000Z",
    });

    expect(outcome.kind).toBe("connected");
    expect(outcome.channel.organizationId).toBe("org_1");
    expect(
      await channels.getCredentials({
        organizationId: "org_1",
        provider: "shopify",
        externalId: "demo.myshopify.com",
      }),
    ).toEqual({
        accessToken: "token",
        scope: "read_products",
        refreshToken: null,
        expiresAt: null,
      });
  });
});

describe("applyInventoryWebhook routing", () => {
  test("acknowledges an event for an unknown channel without claiming it", async () => {
    const webhookEvents = createFakeWebhookEventRepository();
    const apply = createApplyInventoryWebhook({
      inventory: createFakeInventoryRepository(),
      channels: createFakeChannelRepository(),
      webhookEvents,
      clock: createFixedClock(new Date("2026-11-02T00:00:00.000Z")),
      logger: createCapturingLogger(),
    });

    const outcome = await apply({
      provider: "shopify",
      externalId: "missing.myshopify.com",
      deliveryId: "delivery-1",
      eventId: null,
      topic: "inventory_levels/update",
      event: {
        kind: "inventory_level_updated",
        inventoryItemExternalId: "300",
        locationExternalId: "400",
        available: 1,
        updatedAt: null,
      },
      traceId: "trace-1",
    });

    expect(outcome).toEqual({ kind: "unknown_channel" });
    expect(webhookEvents.claimed.size).toBe(0);
  });
});
