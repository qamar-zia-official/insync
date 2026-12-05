import { describe, expect, test } from "bun:test";
import {
  createCapturingLogger,
  createFakeOrganizationRepository,
  createFakePendingInstallRepository,
  createFixedClock,
} from "../../testing";
import { createClaimPendingInstall } from "./claim-pending-install.use-case";
import { createCompletePendingInstall } from "./complete-pending-install.use-case";
import { createCreatePendingInstall } from "./create-pending-install.use-case";
import { createFailPendingInstall } from "./fail-pending-install.use-case";

const NOW = new Date("2026-11-30T12:00:00.000Z");

function setup() {
  const organizations = createFakeOrganizationRepository();
  const pendingInstalls = createFakePendingInstallRepository();
  const clock = createFixedClock(NOW);
  const logger = createCapturingLogger();
  const createPendingInstall = createCreatePendingInstall({
    organizations,
    pendingInstalls,
    clock,
    logger,
  });
  const claimPendingInstall = createClaimPendingInstall({
    pendingInstalls,
    clock,
  });
  const completePendingInstall = createCompletePendingInstall({
    pendingInstalls,
    clock,
  });
  const failPendingInstall = createFailPendingInstall({
    pendingInstalls,
    clock,
  });
  return {
    organizations,
    pendingInstalls,
    clock,
    createPendingInstall,
    claimPendingInstall,
    completePendingInstall,
    failPendingInstall,
  };
}

const baseInput = {
  provider: "shopify" as const,
  externalId: "demo.myshopify.com",
  scopes: ["read_products"],
  redirectUri: "https://api.example.com/shopify/callback",
  requestId: "req_1",
  userAgent: "test-agent",
};

describe("pending install use cases", () => {
  test("create revokes the previous pending install for the same shop", async () => {
    const deps = setup();
    const organization = await deps.organizations.create({
      name: "Acme",
      slug: "acme",
    });

    const first = await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_1",
    });
    expect(first.kind).toBe("created");
    if (first.kind !== "created") return;

    const second = await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_2",
    });
    expect(second.kind).toBe("created");
    if (second.kind !== "created") return;

    const firstAfter = deps.pendingInstalls.installs.get(first.install.id);
    expect(firstAfter?.status).toBe("revoked");
    expect(firstAfter?.revokedAt).toBe(NOW.toISOString());
    expect(second.install.status).toBe("pending");
    expect(second.install.expiresAt).toBe("2026-11-30T12:10:00.000Z");
    expect(second.install.requestId).toBe("req_1");
    expect(second.install.userAgent).toBe("test-agent");
  });

  test("create returns organization_not_found for an unknown organization", async () => {
    const deps = setup();
    const outcome = await deps.createPendingInstall({
      ...baseInput,
      organizationId: "missing",
      state: "state_1",
    });
    expect(outcome).toEqual({ kind: "organization_not_found" });
  });

  test("claim matches state, provider and shop, and is one-shot", async () => {
    const deps = setup();
    const organization = await deps.organizations.create({
      name: "Acme",
      slug: "acme",
    });
    await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_1",
    });

    const wrongShop = await deps.claimPendingInstall({
      ...baseInput,
      externalId: "other.myshopify.com",
      state: "state_1",
      callbackHost: null,
      providerTimestamp: null,
    });
    expect(wrongShop.kind).toBe("invalid");

    const claimed = await deps.claimPendingInstall({
      ...baseInput,
      state: "state_1",
      callbackHost: "admin.shopify.com/store/demo",
      providerTimestamp: 1_796_000_000,
    });
    expect(claimed.kind).toBe("claimed");
    if (claimed.kind !== "claimed") return;
    expect(claimed.install.status).toBe("processing");
    expect(claimed.install.callbackHost).toBe(
      "admin.shopify.com/store/demo",
    );

    const replay = await deps.claimPendingInstall({
      ...baseInput,
      state: "state_1",
      callbackHost: null,
      providerTimestamp: null,
    });
    expect(replay.kind).toBe("invalid");
  });

  test("claim rejects an expired install", async () => {
    const deps = setup();
    const organization = await deps.organizations.create({
      name: "Acme",
      slug: "acme",
    });
    await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_1",
    });

    deps.clock.advance(10 * 60 * 1000 + 1);

    const outcome = await deps.claimPendingInstall({
      ...baseInput,
      state: "state_1",
      callbackHost: null,
      providerTimestamp: null,
    });
    expect(outcome.kind).toBe("invalid");
  });

  test("complete consumes a claimed install and links the channel", async () => {
    const deps = setup();
    const organization = await deps.organizations.create({
      name: "Acme",
      slug: "acme",
    });
    const created = await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_1",
    });
    if (created.kind !== "created") throw new Error("install not created");

    await deps.claimPendingInstall({
      ...baseInput,
      state: "state_1",
      callbackHost: null,
      providerTimestamp: null,
    });

    const completed = await deps.completePendingInstall({
      pendingInstallId: created.install.id,
      channelId: "channel_1",
    });
    expect(completed.kind).toBe("completed");
    if (completed.kind !== "completed") return;
    expect(completed.install.status).toBe("consumed");
    expect(completed.install.channelId).toBe("channel_1");
    expect(completed.install.consumedAt).toBe(NOW.toISOString());
  });

  test("fail records the reason for a claimed install", async () => {
    const deps = setup();
    const organization = await deps.organizations.create({
      name: "Acme",
      slug: "acme",
    });
    const created = await deps.createPendingInstall({
      ...baseInput,
      organizationId: organization.id,
      state: "state_1",
    });
    if (created.kind !== "created") throw new Error("install not created");

    await deps.claimPendingInstall({
      ...baseInput,
      state: "state_1",
      callbackHost: null,
      providerTimestamp: null,
    });

    const failed = await deps.failPendingInstall({
      pendingInstallId: created.install.id,
      reason: "dependency_failed",
    });
    expect(failed.kind).toBe("failed");
    if (failed.kind !== "failed") return;
    expect(failed.install.status).toBe("failed");
    expect(failed.install.failureReason).toBe("dependency_failed");
  });
});
