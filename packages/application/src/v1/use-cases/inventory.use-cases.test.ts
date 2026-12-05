import { describe, expect, test } from "bun:test";
import {
  AppError,
  type InventorySnapshot,
  type ChannelScope,
} from "@repo/domain";
import {
  createCapturingLogger,
  createFakeInventoryRepository,
  createFakeInventorySource,
  createFakeInventorySourceRegistry,
  createFakeChannelRepository,
  createFakeSyncRunRepository,
  createFakeWebhookEventRepository,
  createFixedClock,
} from "../../testing";
import { createAdjustInventoryLevel } from "./adjust-inventory-level.use-case";
import { createApplyInventoryWebhook } from "./apply-inventory-webhook.use-case";
import { createSyncInventory } from "./sync-inventory.use-case";

const scope: ChannelScope = {
  organizationId: "org_1",
  provider: "shopify",
  externalId: "demo.myshopify.com",
};

const snapshot: InventorySnapshot = {
  products: [
    {
      externalId: "100",
      title: "Widget",
      status: "active",
      updatedAt: "2026-11-01T00:00:00.000Z",
      variants: [
        {
          externalId: "200",
          title: "Default",
          sku: "WIDGET-1",
          inventoryItemExternalId: "300",
          tracked: true,
        },
      ],
    },
  ],
  locations: [
    { externalId: "400", name: "Main", isActive: true },
  ],
  levels: [
    {
      inventoryItemExternalId: "300",
      locationExternalId: "400",
      available: 12,
      updatedAt: "2026-11-01T00:00:00.000Z",
    },
  ],
};

async function pair() {
  const channels = createFakeChannelRepository();
  await channels.upsert({
    organizationId: scope.organizationId,
    provider: scope.provider,
    externalId: scope.externalId,
    name: "Demo",
    status: "active",
    installedAt: "2026-11-01T00:00:00.000Z",
    uninstalledAt: null,
  });
  return {
    channels,
    inventory: createFakeInventoryRepository(),
    syncRuns: createFakeSyncRunRepository(),
    webhookEvents: createFakeWebhookEventRepository(),
    clock: createFixedClock(new Date("2026-11-02T00:00:00.000Z")),
    logger: createCapturingLogger(),
  };
}

describe("syncInventory", () => {
  test("replaces the projection and records a successful run", async () => {
    const deps = await pair();
    const source = createFakeInventorySource(snapshot);
    const sync = createSyncInventory({
      channels: deps.channels,
      inventory: deps.inventory,
      syncRuns: deps.syncRuns,
      sources: createFakeInventorySourceRegistry({ shopify: source }),
      clock: deps.clock,
      logger: deps.logger,
    });

    const outcome = await sync({ scope, trigger: "manual", actor: "test" });

    expect(outcome.kind).toBe("synced");
    expect(deps.syncRuns.runs).toHaveLength(1);
    expect(deps.syncRuns.runs[0]?.status).toBe("succeeded");
    expect(deps.inventory.levels.size).toBe(1);
    if (outcome.kind === "synced") {
      expect(outcome.counts).toEqual({
        products: 1,
        variants: 1,
        locations: 1,
        levels: 1,
      });
    }
  });

  test("records a failed run and rethrows provider faults", async () => {
    const deps = await pair();
    const source = createFakeInventorySource(snapshot);
    source.fetchSnapshot = async () => {
      throw new AppError("dependency_timeout");
    };
    const sync = createSyncInventory({
      channels: deps.channels,
      inventory: deps.inventory,
      syncRuns: deps.syncRuns,
      sources: createFakeInventorySourceRegistry({ shopify: source }),
      clock: deps.clock,
      logger: deps.logger,
    });

    await expect(
      sync({ scope, trigger: "manual", actor: "test" }),
    ).rejects.toThrow();

    expect(deps.syncRuns.runs).toHaveLength(1);
    expect(deps.syncRuns.runs[0]?.status).toBe("failed");
    expect(deps.syncRuns.runs[0]?.error).toBe("dependency_timeout");
  });

  test("does not sync an uninstalled channel", async () => {
    const deps = await pair();
    await deps.channels.markUninstalled(
      scope,
      "2026-11-02T00:00:00.000Z",
    );
    const sync = createSyncInventory({
      channels: deps.channels,
      inventory: deps.inventory,
      syncRuns: deps.syncRuns,
      sources: createFakeInventorySourceRegistry({
        shopify: createFakeInventorySource(snapshot),
      }),
      clock: deps.clock,
      logger: deps.logger,
    });

    const outcome = await sync({
      scope,
      trigger: "manual",
      actor: "test",
    });
    expect(outcome).toEqual({ kind: "channel_inactive", status: "uninstalled" });
    expect(deps.syncRuns.runs).toHaveLength(0);
  });
});

describe("applyInventoryWebhook", () => {
  test("applies a level update once and treats a redelivery as duplicate", async () => {
    const deps = await pair();
    const apply = createApplyInventoryWebhook({
      inventory: deps.inventory,
      channels: deps.channels,
      webhookEvents: deps.webhookEvents,
      clock: deps.clock,
      logger: deps.logger,
    });
    const input = {
      provider: scope.provider,
      externalId: scope.externalId,
      deliveryId: "delivery-1",
      eventId: null,
      topic: "inventory_levels/update",
      event: {
        kind: "inventory_level_updated" as const,
        inventoryItemExternalId: "300",
        locationExternalId: "400",
        available: 5,
        updatedAt: "2026-11-02T00:00:00.000Z",
      },
      traceId: "trace-1",
    };

    expect(await apply(input)).toEqual({ kind: "applied" });
    expect(await apply(input)).toEqual({ kind: "duplicate" });
    expect(deps.inventory.levels.size).toBe(1);
  });

  test("uninstall marks the channel inactive", async () => {
    const deps = await pair();
    const apply = createApplyInventoryWebhook({
      inventory: deps.inventory,
      channels: deps.channels,
      webhookEvents: deps.webhookEvents,
      clock: deps.clock,
      logger: deps.logger,
    });

    const outcome = await apply({
      provider: scope.provider,
      externalId: scope.externalId,
      deliveryId: "delivery-2",
      eventId: null,
      topic: "app/uninstalled",
      event: { kind: "channel_uninstalled" },
      traceId: "trace-2",
    });

    expect(outcome).toEqual({ kind: "applied" });
    expect((await deps.channels.find(scope))?.status).toBe("uninstalled");
  });
});

describe("adjustInventoryLevel", () => {
  test("writes to the provider before changing the local projection", async () => {
    const deps = await pair();
    const source = createFakeInventorySource(snapshot);
    await deps.inventory.applyLevel({
      scope,
      inventoryItemExternalId: "300",
      locationExternalId: "400",
      available: 12,
      providerUpdatedAt: null,
      source: "sync",
      reason: "correction",
      actor: "test",
    });
    const adjust = createAdjustInventoryLevel({
      inventory: deps.inventory,
      channels: deps.channels,
      sources: createFakeInventorySourceRegistry({ shopify: source }),
      clock: deps.clock,
      logger: deps.logger,
    });
    const level = [...deps.inventory.levels.values()][0]!;

    const outcome = await adjust({
      scope,
      levelId: level.id,
      available: 8,
      reason: "correction",
      source: "manual",
      note: null,
      applyToProvider: true,
      actor: "operator",
    });

    expect(outcome.kind).toBe("updated");
    expect(source.written).toHaveLength(1);
    expect(source.written[0]?.available).toBe(8);
    expect(deps.inventory.levels.get("300:400")?.available).toBe(8);
  });

  test("leaves the projection unchanged when the provider write fails", async () => {
    const deps = await pair();
    const source = createFakeInventorySource(snapshot);
    source.setAvailableLevel = async () => {
      throw new AppError("uncertain_outcome");
    };
    await deps.inventory.applyLevel({
      scope,
      inventoryItemExternalId: "300",
      locationExternalId: "400",
      available: 12,
      providerUpdatedAt: null,
      source: "sync",
      reason: "correction",
      actor: "test",
    });
    const adjust = createAdjustInventoryLevel({
      inventory: deps.inventory,
      channels: deps.channels,
      sources: createFakeInventorySourceRegistry({ shopify: source }),
      clock: deps.clock,
      logger: deps.logger,
    });
    const level = [...deps.inventory.levels.values()][0]!;

    await expect(
      adjust({
        scope,
        levelId: level.id,
        available: 3,
        reason: "correction",
        source: "manual",
        note: null,
        applyToProvider: true,
        actor: "operator",
      }),
    ).rejects.toThrow();

    expect(deps.inventory.levels.get("300:400")?.available).toBe(12);
  });
});
