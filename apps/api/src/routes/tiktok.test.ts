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
import {
  createTikTokShopOAuthConnector,
  createTikTokShopRuntime,
  type TikTokShopOAuthConnector,
} from "@repo/integrations/tiktok-shop/v1";
import type { AppEnv } from "../lib/types";
import { createTikTokRoutes } from "./tiktok";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SHOP_ID = "7494049642642441621";
const SHOP_CIPHER = "cipher";
const NOW = new Date("2026-11-30T12:00:00.000Z");

function createOAuth(
  overrides: Partial<TikTokShopOAuthConnector> = {},
): TikTokShopOAuthConnector {
  const connector = createTikTokShopOAuthConnector({
    runtime: createTikTokShopRuntime("app-key", "app-secret", {
      fetch: (async () => {
        throw new Error("unexpected network call in route test");
      }) as unknown as typeof fetch,
      now: () => NOW,
    }),
    serviceId: "service-id",
  });
  return Object.assign(connector, overrides);
}

function createTestApp(
  captured: {
    organizationId?: string;
    externalId?: string;
    accessToken?: string;
  },
  oauth: TikTokShopOAuthConnector = createOAuth(),
) {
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
    c.set("requestId", "test-request");
    c.set(
      "container",
      {
        env: {
          WEB_APP_URL: undefined,
        },
        logger,
        tiktokOAuth: oauth,
        useCases,
      } as never,
    );
    await next();
  });
  app.route("/", createTikTokRoutes());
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

describe("TikTok Shop OAuth routes", () => {
  test("install creates a pending install and redirects to seller authorization", async () => {
    const { app, pendingInstalls } = createTestApp({});
    const response = await app.request(
      `/tiktok/install?shop=${SHOP_ID}&org=${ORG_ID}`,
    );

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    expect(location.host).toBe("services.tiktokshop.com");
    expect(location.pathname).toBe("/open/authorize");
    expect(location.searchParams.get("service_id")).toBe("service-id");

    const state = location.searchParams.get("state")!;
    expect(state).toHaveLength(64);

    const installs = [...pendingInstalls.installs.values()];
    expect(installs[0]?.organizationId).toBe(ORG_ID);
    expect(installs[0]?.externalId).toBe(SHOP_ID);
    expect(installs[0]?.state).toBe(state);
    expect(installs[0]?.status).toBe("pending");
  });

  test("callback claims by state, exchanges the code and stores credentials", async () => {
    const captured: {
      organizationId?: string;
      externalId?: string;
      accessToken?: string;
    } = {};
    const oauth = createOAuth({
      callback: async () => ({
        session: {
          accessToken: "access-token",
          refreshToken: "refresh-token",
          expiresAt: "2027-01-01T00:00:00.000Z",
          scope: "order.read",
          shopId: SHOP_ID,
          shopName: "Demo Shop",
          shopCipher: SHOP_CIPHER,
        },
        headers: new Headers(),
      }),
    });
    const { app, pendingInstalls, channels } = createTestApp(captured, oauth);

    const install = await app.request(
      `/tiktok/install?shop=${SHOP_ID}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;

    const response = await app.request(
      `/tiktok/callback?${new URLSearchParams({ code: "auth-code", state }).toString()}`,
    );
    expect(response.status).toBe(302);

    expect(captured.organizationId).toBe(ORG_ID);
    expect(captured.externalId).toBe(SHOP_ID);
    expect(captured.accessToken).toBe("access-token");

    const installs = [...pendingInstalls.installs.values()];
    expect(installs[0]?.status).toBe("consumed");
    expect(installs[0]?.channelId).toBe(
      [...channels.channels.values()][0]?.id,
    );
  });

  test("a failed exchange records the pending install failure", async () => {
    const captured: Record<string, string | undefined> = {};
    const oauth = createOAuth({
      callback: async () => {
        throw new AppError("dependency_failed", {
          context: { reason: "token_exchange_failed" },
        });
      },
    });
    const { app, pendingInstalls } = createTestApp(captured, oauth);

    const install = await app.request(
      `/tiktok/install?shop=${SHOP_ID}&org=${ORG_ID}`,
    );
    const state = new URL(install.headers.get("location")!).searchParams.get(
      "state",
    )!;

    const response = await app.request(
      `/tiktok/callback?${new URLSearchParams({ code: "auth-code", state }).toString()}`,
    );
    expect(response.status).toBe(502);

    const installs = [...pendingInstalls.installs.values()];
    expect(installs[0]?.status).toBe("failed");
  });
});
