import { Hono } from "hono";
import { describeFault } from "@repo/application/v1";
import { OrganizationParamsSchema } from "@repo/contracts";
import { AppError } from "@repo/domain";
import {
  normalizeTikTokShopId,
} from "@repo/integrations/tiktok-shop/v1";
import type { AppEnv } from "../lib/types";

function createOAuthState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parseProviderTimestamp(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function createTikTokRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/tiktok/install", async (c) => {
    const container = c.get("container");
    if (!container.tiktokOAuth) {
      throw new AppError("unsupported", {
        context: { provider: "tiktok", reason: "not_configured" },
      });
    }
    const shop = normalizeTikTokShopId(c.req.query("shop") ?? "");
    if (shop.length < 4) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_shop_id" },
      });
    }
    const parsed = OrganizationParamsSchema.safeParse({
      organizationId: c.req.query("org") ?? c.req.query("organizationId") ?? "",
    });
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "missing_organization_id" },
      });
    }

    const redirectUri = new URL("/tiktok/callback", c.req.url).toString();
    const created = await container.useCases.createPendingInstall({
      organizationId: parsed.data.organizationId,
      provider: "tiktok",
      externalId: shop,
      state: createOAuthState(),
      scopes: [],
      redirectUri,
      requestId: c.get("requestId"),
      userAgent: c.req.header("user-agent") ?? null,
    });
    if (created.kind === "organization_not_found") {
      throw new AppError("not_found", {
        context: { organizationId: parsed.data.organizationId },
      });
    }

    const authorizeUrl = container.tiktokOAuth.begin({
      state: created.install.state,
      useUsDomain: c.req.query("region") === "us",
    });

    return c.redirect(authorizeUrl, 302);
  });

  app.get("/tiktok/callback", async (c) => {
    const container = c.get("container");
    if (!container.tiktokOAuth) {
      throw new AppError("unsupported", {
        context: { provider: "tiktok", reason: "not_configured" },
      });
    }
    const query = c.req.query();
    const state = query.state;
    const code = query.code;
    if (!state) {
      throw new AppError("validation_failed", {
        context: { reason: "missing_state" },
      });
    }
    if (!code) {
      throw new AppError("validation_failed", {
        context: { reason: "missing_code" },
      });
    }

    // TikTok's callback does not carry the shop id, so the claim is matched by
    // the 256-bit state alone. The state is single-use and expires.
    const claimed = await container.useCases.claimPendingInstall({
      provider: "tiktok",
      state,
      callbackHost: null,
      providerTimestamp: parseProviderTimestamp(query.timestamp),
    });
    if (claimed.kind === "invalid") {
      throw new AppError("unauthenticated", {
        context: { reason: "invalid_or_expired_install_state" },
      });
    }

    try {
      const { session } = await container.tiktokOAuth.callback({
        code,
        shopId: claimed.install.externalId,
      });
      if (session.shopId !== claimed.install.externalId) {
        throw new AppError("unauthenticated", {
          context: {
            reason: "shop_mismatch",
            expected: claimed.install.externalId,
            received: session.shopId,
          },
        });
      }

      const outcome = await container.useCases.connectChannel({
        organizationId: claimed.install.organizationId,
        provider: "tiktok",
        externalId: session.shopId,
        name: session.shopName,
        credentials: {
          accessToken: session.accessToken,
          scope: session.scope,
          refreshToken: session.refreshToken,
          expiresAt: session.expiresAt,
        },
        at: new Date().toISOString(),
      });

      const completed = await container.useCases.completePendingInstall({
        pendingInstallId: claimed.install.id,
        channelId: outcome.channel.id,
      });
      if (completed.kind === "invalid") {
        throw new AppError("conflict", {
          context: { reason: "pending_install_already_finished" },
        });
      }

      if (container.env.WEB_APP_URL) {
        return c.redirect(
          `${container.env.WEB_APP_URL.replace(/\/$/, "")}/?installed=${
            outcome.channel.externalId
          }`,
          302,
        );
      }
      return c.redirect("/", 302);
    } catch (error) {
      try {
        await container.useCases.failPendingInstall({
          pendingInstallId: claimed.install.id,
          reason: describeFault(error),
        });
      } catch (failure) {
        container.logger.error("pending_install.fail_record_failed", {
          pendingInstallId: claimed.install.id,
          reason: describeFault(failure),
        });
      }
      throw error;
    }
  });

  return app;
}
