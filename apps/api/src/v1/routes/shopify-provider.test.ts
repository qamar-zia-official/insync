import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  createCapturingLogger,
  createFakeChannelRepository,
  createFakeInventorySource,
} from "@repo/application/testing";
import { createGetChannel } from "@repo/application/v1";
import type { InventorySnapshot, ProviderKey } from "@repo/domain";
import { onError } from "../../lib/errors";
import type { AppEnv } from "../../lib/types";
import { createV1Router } from "../router";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const CHANNEL_ID = "22222222-2222-4222-8222-222222222222";
const SHOP = "demo.myshopify.com";
const TOKEN = "operator-token";

const SNAPSHOT: InventorySnapshot = {
  products: [
    {
      externalId: "1",
      title: "Shirt",
      status: "ACTIVE",
      updatedAt: "2026-11-01T00:00:00.000Z",
      variants: [
        {
          externalId: "10",
          title: "Small",
          sku: "SHIRT-S",
          inventoryItemExternalId: "100",
          tracked: true,
        },
      ],
    },
    {
      externalId: "2",
      title: "Hat",
      status: "ACTIVE",
      updatedAt: null,
      variants: [],
    },
    {
      externalId: "3",
      title: "Socks",
      status: "DRAFT",
      updatedAt: null,
      variants: [],
    },
  ],
  locations: [
    { externalId: "5", name: "Main", isActive: true },
    { externalId: "6", name: "Overflow", isActive: false },
  ],
  levels: [
    {
      inventoryItemExternalId: "100",
      locationExternalId: "5",
      available: 7,
      updatedAt: "2026-11-01T00:00:00.000Z",
    },
    {
      inventoryItemExternalId: "100",
      locationExternalId: "6",
      available: 0,
      updatedAt: null,
    },
  ],
};

function createTestApp(provider: ProviderKey = "shopify") {
  const channels = createFakeChannelRepository();
  channels.channels.set(`${ORG_ID}:${provider}:${SHOP}`, {
    id: CHANNEL_ID,
    organizationId: ORG_ID,
    provider,
    externalId: SHOP,
    name: "Demo",
    status: "active",
    installedAt: "2026-11-01T00:00:00.000Z",
    uninstalledAt: null,
  });

  const source = createFakeInventorySource(SNAPSHOT);
  const container = {
    env: {
      OPERATOR_API_TOKEN: TOKEN,
      NODE_ENV: "test",
    },
    logger: createCapturingLogger(),
    sources: {
      get(name: string) {
        if (name !== "shopify") throw new Error(`unexpected provider ${name}`);
        return source;
      },
    },
    useCases: {
      getChannel: createGetChannel({ channels }),
    },
  };

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("env", container.env as never);
    c.set("container", container as never);
    c.set("requestId", "test-request");
    await next();
  });
  app.route("/", createV1Router());
  app.onError(onError);
  return { app, source };
}

function auth(token = TOKEN): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

describe("Shopify provider routes", () => {
  test("lists provider products with a cursor page under the organization path", async () => {
    const { app } = createTestApp();
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/products?limit=2`,
      { headers: auth() },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { externalId: string }[];
      page: { limit: number; nextCursor: string | null };
    };
    expect(body.data.map((product) => product.externalId)).toEqual(["1", "2"]);
    expect(body.page).toEqual({ limit: 2, nextCursor: "2" });

    const next = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/products?limit=2&cursor=2`,
      { headers: auth() },
    );
    const nextBody = (await next.json()) as {
      data: { externalId: string }[];
      page: { nextCursor: string | null };
    };
    expect(nextBody.data.map((product) => product.externalId)).toEqual(["3"]);
    expect(nextBody.page.nextCursor).toBeNull();
  });

  test("lists provider locations", async () => {
    const { app } = createTestApp();
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/locations`,
      { headers: auth() },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { externalId: string }[];
      page: { nextCursor: string | null };
    };
    expect(body.data.map((location) => location.externalId)).toEqual([
      "5",
      "6",
    ]);
    expect(body.page.nextCursor).toBeNull();
  });

  test("lists provider inventory levels", async () => {
    const { app } = createTestApp();
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/levels`,
      { headers: auth() },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: {
        inventoryItemExternalId: string;
        locationExternalId: string;
        available: number;
        updatedAt: string | null;
      }[];
    };
    expect(body.data).toEqual([
      {
        inventoryItemExternalId: "100",
        locationExternalId: "5",
        available: 7,
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        inventoryItemExternalId: "100",
        locationExternalId: "6",
        available: 0,
        updatedAt: null,
      },
    ]);
  });

  test("returns the complete provider snapshot", async () => {
    const { app } = createTestApp();
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/inventory`,
      { headers: auth() },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: InventorySnapshot };
    expect(body.data).toEqual(SNAPSHOT);
  });

  test("requires operator authentication", async () => {
    const { app } = createTestApp();
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/products`,
    );

    expect(response.status).toBe(401);
  });

  test("rejects a channel that is not Shopify", async () => {
    const { app } = createTestApp("tiktok");
    const response = await app.request(
      `/organizations/${ORG_ID}/channels/${CHANNEL_ID}/shopify/products`,
      { headers: auth() },
    );

    expect(response.status).toBe(501);
  });
});
