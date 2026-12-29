import { Hono } from "hono";
import { z } from "zod";
import { describeFault } from "@repo/application/v1";
import { OrganizationParamsSchema } from "@repo/contracts";
import { AppError } from "@repo/domain";
import {
  SHOPIFY_DEFAULT_SCOPES,
  SHOPIFY_WEBHOOK_TOPICS,
  assertShopDomain,
  registerShopifyWebhooks,
} from "@repo/integrations/shopify/v1";
import type { AppEnv } from "../lib/types";

const CALLBACK_PATH = "/shopify/callback";

const AccessTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  scope: z.string().optional(),
});

function createOAuthState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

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

function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

/**
 * Shopify signs the callback query with the app secret. The signed message is
 * every query parameter except `hmac`/`signature`, sorted by key and encoded as
 * a URL query string (this mirrors `@shopify/shopify-api`).
 */
async function verifyCallbackHmac(
  query: Record<string, string | undefined>,
  secret: string,
): Promise<boolean> {
  const received = query.hmac;
  if (!received) return false;

  const params = new URLSearchParams();
  for (const key of Object.keys(query).sort()) {
    if (key === "hmac" || key === "signature") continue;
    const value = query[key];
    if (value !== undefined) params.append(key, value);
  }

  const message = params.toString().replaceAll("+", "%20");
  const expected = await hmacHex(secret, message);
  return timingSafeEqual(received, expected);
}

function parseProviderTimestamp(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function createShopifyRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/shopify/install", async (c) => {
    const container = c.get("container");
    const shop = assertShopDomain(c.req.query("shop") ?? "");
    const parsed = OrganizationParamsSchema.safeParse({
      organizationId: c.req.query("org") ?? c.req.query("organizationId") ?? "",
    });
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "missing_organization_id" },
      });
    }

    const redirectUri = new URL(CALLBACK_PATH, c.req.url).toString();
    const created = await container.useCases.createPendingInstall({
      organizationId: parsed.data.organizationId,
      provider: "shopify",
      externalId: shop,
      state: createOAuthState(),
      scopes: SHOPIFY_DEFAULT_SCOPES,
      redirectUri,
      requestId: c.get("requestId"),
      userAgent: c.req.header("user-agent") ?? null,
    });
    if (created.kind === "organization_not_found") {
      throw new AppError("not_found", {
        context: { organizationId: parsed.data.organizationId },
      });
    }

    const authorizeUrl = new URL(`https://${shop}/admin/oauth/authorize`);
    authorizeUrl.searchParams.set("client_id", container.env.SHOPIFY_CLIENT_ID);
    authorizeUrl.searchParams.set("scope", created.install.scopes.join(","));
    authorizeUrl.searchParams.set("redirect_uri", created.install.redirectUri);
    authorizeUrl.searchParams.set("state", created.install.state);

    return c.redirect(authorizeUrl.toString(), 302);
  });

  app.get("/shopify/callback", async (c) => {
    const container = c.get("container");
    const query = c.req.query();

    if (
      !(await verifyCallbackHmac(query, container.env.SHOPIFY_CLIENT_SECRET))
    ) {
      throw new AppError("unauthenticated", {
        context: { reason: "invalid_oauth_hmac" },
      });
    }

    const shop = assertShopDomain(query.shop ?? "");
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

    const claimed = await container.useCases.claimPendingInstall({
      provider: "shopify",
      state,
      externalId: shop,
      callbackHost: query.host ?? null,
      providerTimestamp: parseProviderTimestamp(query.timestamp),
    });
    if (claimed.kind === "invalid") {
      throw new AppError("unauthenticated", {
        context: { reason: "invalid_or_expired_install_state" },
      });
    }

    try {
      const tokenResponse = await fetch(
        `https://${shop}/admin/oauth/access_token`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            client_id: container.env.SHOPIFY_CLIENT_ID,
            client_secret: container.env.SHOPIFY_CLIENT_SECRET,
            code,
          }),
        },
      );

      if (!tokenResponse.ok) {
        throw new AppError("dependency_failed", {
          context: {
            provider: "shopify",
            operation: "oauth.token_exchange",
            status: tokenResponse.status,
          },
        });
      }

      let tokenPayload: unknown;
      try {
        tokenPayload = await tokenResponse.json();
      } catch {
        throw new AppError("dependency_failed", {
          context: { provider: "shopify", reason: "invalid_token_response" },
        });
      }
      const tokens = AccessTokenResponseSchema.safeParse(tokenPayload);
      if (!tokens.success) {
        throw new AppError("dependency_failed", {
          context: { provider: "shopify", reason: "invalid_token_response" },
        });
      }

      // Register the webhook subscriptions BEFORE completing the install so a
      // registration failure marks the install as failed and the merchant can
      // simply reinstall. Shopify signs the events with the app webhook
      // secret, so no secret material is sent here.
      const webhookBaseUrl =
        container.env.SHOPIFY_WEBHOOK_BASE_URL ?? container.env.WEB_APP_URL;
      if (!webhookBaseUrl) {
        throw new AppError("unsupported", {
          context: { reason: "webhook_base_url_not_configured" },
        });
      }
      const registration = await registerShopifyWebhooks({
        shopDomain: shop,
        accessToken: tokens.data.access_token,
        baseUrl: webhookBaseUrl,
      });
      container.logger.info("shopify.webhooks.registered", {
        shop,
        address: registration.address,
        registered: registration.registered,
        alreadyRegistered: registration.alreadyRegistered,
      });

      const outcome = await container.useCases.connectChannel({
        organizationId: claimed.install.organizationId,
        provider: "shopify",
        externalId: shop,
        name: null,
        credentials: {
          accessToken: tokens.data.access_token,
          scope: tokens.data.scope ?? "",
          refreshToken: null,
          expiresAt: null,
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
