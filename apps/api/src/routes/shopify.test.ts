import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  createClaimPendingInstall,
  createCompletePendingInstall,
  createConnectChannel,
  createCreatePendingInstall,
  createFailPendingInstall,
  createGetOrganization,
} from "@repo/application/v1";
import {
  createCapturingLogger,
  createFakeChannelRepository,
  createFakeOrganizationRepository,
  createFakePendingInstallRepository,
  createFixedClock,
} from "@repo/application/testing";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../lib/types";
import { createShopifyRoutes } from "./shopify";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SHOP = "demo.myshopify.com";
const SECRET = "test-shopify-client-secret";
const NOW = new Date("2026-11-30T12:00:00.000Z");

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function signedQuery(
  params: Record<string, string>,
): Promise<Record<string, string>> {
  const search = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    search.append(key, params[key]!);
  }
  const message = search.toString().replaceAll("+", "%20");
  return { ...params, hmac: await hmacHex(SECRET, message) };
}

function createTestApp(captured: {
  organizationId?: string;
  externalId?: string;
  accessToken?: string;
}) {
  const organizations = createFakeOrganizationRepository();
  organizations.organizations.set(ORG_ID, {
    id: ORG_ID,
    name: "Acme",
    slug: "acme",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
  });

  const pendingInstalls = createFakePendingInstallRepository();
  const channels = createFakeChannelRepository();
  const clock = createFixedClock(NOW);
  const logger = createCapturingLogger();
  const connectChannel = createConnectChannel({ channels, logger });

  const useCases = {
    getOrganization: createGetOrganization({ organizations }),
    createPendingInstall: createCreatePendingInstall({
      organizations,
      pendingInstalls,
      clock,
      logger,
    }),
    claimPendingInstall: createClaimPendingInstall({ pendingInstalls, clock }),
    completePendingInstall: createCompletePendingInstall({
      pendingInstalls,
      clock,
    }),
    failPendingInstall: createFailPendingInstall({ pendingInstalls, clock }),
    connectChannel: async (input: Parameters<typeof connectChannel>[0]) => {
      captured.organizationId = input.organizationId;
      captured.externalId = input.externalId;
      captured.accessToken = input.credentials.accessToken;
      return connectChannel(input);
    },
  };

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set(
      "container",
      {
        env: {
          SHOPIFY_CLIENT_ID: "client-id",
          SHOPIFY_CLIENT_SECRET: SECRET,
          SHOPIFY_APP_HOST: "api.example.com",
          SHOPIFY_WEBHOOK_BASE_URL: "https://api.example.com",
          WEB_APP_URL: undefined,
        },
        logger,
        useCases,
      } as never,
    );
    await next();
  });
  app.route("/", createShopifyRoutes());
  app.onError((error, c) => {
    const statusByCode: Record<string, number> = {
      unauthenticated: 401,
      not_found: 404,
      validation_failed: 422,
      conflict: 409,
      dependency_failed: 502,
    };
    const status =
      error instanceof AppError ? (statusByCode[error.code] ?? 500) : 500;
    return c.json({ error: { message: error.message } }, status as 401);
  });

  return { app, pendingInstalls, channels };
}

describe("Shopify OAuth routes", () => {
  test("install creates a pending install and redirects with its state", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const response = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("set-cookie")).toBeNull();
    const location = new URL(response.headers.get("location")!);
    expect(location.host).toBe(SHOP);
    expect(location.pathname).toBe("/admin/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("client-id");
    expect(location.searchParams.get("redirect_uri")).toContain(
      "/shopify/callback",
    );

    const state = location.searchParams.get("state")!;
    expect(state).toHaveLength(64);

    const installs = [...pendingInstalls.installs.values()];
    expect(installs).toHaveLength(1);
    expect(installs[0]?.organizationId).toBe(ORG_ID);
    expect(installs[0]?.externalId).toBe(SHOP);
    expect(installs[0]?.state).toBe(state);
    expect(installs[0]?.status).toBe("pending");
    expect(installs[0]?.expiresAt).toBe("2026-11-30T12:10:00.000Z");
  });

  test("callback claims the pending install, exchanges the code and consumes it", async () => {
    const captured: {
      organizationId?: string;
      externalId?: string;
      accessToken?: string;
    } = {};
    const { app, pendingInstalls, channels } = createTestApp(captured);

    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;

    const query = await signedQuery({
      code: "auth-code",
      host: "YWRtaW4uc2hvcGlmeS5jb20vc3RvcmUvZGVtby1zaG9w",
      shop: SHOP,
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const originalFetch = globalThis.fetch;
    const webhookCalls: { topic: string; address: string }[] = [];
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/webhooks.json")) {
        const payload = JSON.parse(String(init?.body ?? "{}")) as {
          webhook: { topic: string; address: string };
        };
        webhookCalls.push({
          topic: payload.webhook.topic,
          address: payload.webhook.address,
        });
        return new Response(
          JSON.stringify({ webhook: { id: 123, ...payload.webhook } }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ access_token: "access-token", scope: "read_products" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    try {
      const response = await app.request(
        `/shopify/callback?${new URLSearchParams(query).toString()}`,
      );
      expect(response.status).toBe(302);
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(webhookCalls).toHaveLength(5);
    expect(webhookCalls.map((call) => call.topic)).toEqual([
      "orders/create",
      "orders/updated",
      "orders/cancelled",
      "orders/delete",
      "app/uninstalled",
    ]);
    expect(webhookCalls[0]!.address).toBe(
      "https://api.example.com/v1/webhooks/shopify",
    );

    expect(captured.organizationId).toBe(ORG_ID);
    expect(captured.externalId).toBe(SHOP);
    expect(captured.accessToken).toBe("access-token");

    const installs = [...pendingInstalls.installs.values()];
    expect(installs[0]?.status).toBe("consumed");
    expect(installs[0]?.callbackHost).toBe(query.host);
    expect(installs[0]?.channelId).toBe(
      [...channels.channels.values()][0]?.id,
    );
  });

  test("callback rejects a tampered HMAC without claiming the install", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const query = await signedQuery({
      code: "auth-code",
      shop: SHOP,
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const response = await app.request(
      `/shopify/callback?${new URLSearchParams({
        ...query,
        hmac: "00",
      }).toString()}`,
    );

    expect(response.status).toBe(401);
    expect([...pendingInstalls.installs.values()][0]?.status).toBe("pending");
  });

  test("callback rejects a state that belongs to another shop", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const query = await signedQuery({
      code: "auth-code",
      shop: "other.myshopify.com",
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const response = await app.request(
      `/shopify/callback?${new URLSearchParams(query).toString()}`,
    );

    expect(response.status).toBe(401);
    expect([...pendingInstalls.installs.values()][0]?.status).toBe("pending");
  });

  test("callback records a failed claim when token exchange fails", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const query = await signedQuery({
      code: "auth-code",
      shop: SHOP,
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("nope", { status: 500 })) as unknown as typeof fetch;

    try {
      const response = await app.request(
        `/shopify/callback?${new URLSearchParams(query).toString()}`,
      );
      expect(response.status).toBe(502);
    } finally {
      globalThis.fetch = originalFetch;
    }

    const failed = [...pendingInstalls.installs.values()][0];
    expect(failed?.status).toBe("failed");
    expect(failed?.failureReason).toBe("dependency_failed");
  });

  test("callback fails the install when webhook registration fails", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const query = await signedQuery({
      code: "auth-code",
      shop: SHOP,
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/webhooks.json")) {
        return new Response("boom", { status: 500 });
      }
      return new Response(
        JSON.stringify({ access_token: "access-token", scope: "read_products" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    try {
      const response = await app.request(
        `/shopify/callback?${new URLSearchParams(query).toString()}`,
      );
      expect(response.status).toBe(502);
    } finally {
      globalThis.fetch = originalFetch;
    }

    const failed = [...pendingInstalls.installs.values()][0];
    expect(failed?.status).toBe("failed");
    expect(failed?.failureReason).toBe("dependency_failed");
  });

  test("webhook registration treats an already-registered address as success", async () => {
    const captured: Record<string, string | undefined> = {};
    const { app, pendingInstalls } = createTestApp(captured);
    const install = await app.request(
      `/shopify/install?shop=${SHOP}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const query = await signedQuery({
      code: "auth-code",
      shop: SHOP,
      state,
      timestamp: String(Math.floor(NOW.getTime() / 1000)),
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/webhooks.json")) {
        return new Response(
          JSON.stringify({
            errors: "This webhook address has already been taken",
          }),
          { status: 422, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ access_token: "access-token", scope: "read_products" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    try {
      const response = await app.request(
        `/shopify/callback?${new URLSearchParams(query).toString()}`,
      );
      expect(response.status).toBe(302);
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect([...pendingInstalls.installs.values()][0]?.status).toBe("consumed");
  });

  test("install revokes an older pending install for the same shop", async () => {
    const { app, pendingInstalls } = createTestApp({});

    await app.request(`/shopify/install?shop=${SHOP}&org=${ORG_ID}`);
    await app.request(`/shopify/install?shop=${SHOP}&org=${ORG_ID}`);

    const installs = [...pendingInstalls.installs.values()];
    expect(installs).toHaveLength(2);
    expect(installs.filter((install) => install.status === "revoked")).toHaveLength(
      1,
    );
    expect(installs.filter((install) => install.status === "pending")).toHaveLength(
      1,
    );
  });
});
