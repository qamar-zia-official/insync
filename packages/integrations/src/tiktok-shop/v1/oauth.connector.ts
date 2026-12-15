import { AppError } from "@repo/domain";
import { tikTokShopRequest } from "./client";
import type {
  TikTokShopRuntimeConfig,
} from "./config";
import {
  TIKTOK_SHOP_AUTHORIZE_BASE_URL,
  TIKTOK_SHOP_US_AUTHORIZE_BASE_URL,
} from "./config";
import {
  AuthorizedShopsSchema,
  TokenResponseSchema,
} from "./oauth.provider-schema";

export interface TikTokShopTokenSet {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAt: string;
  readonly scope: string;
}

export interface TikTokShopOAuthSession extends TikTokShopTokenSet {
  readonly shopId: string;
  readonly shopName: string | null;
  readonly shopCipher: string;
}

export interface TikTokShopOAuthConnector {
  begin(input: { readonly state: string; readonly useUsDomain?: boolean }): string;
  callback(input: {
    readonly code: string;
    readonly shopId: string;
  }): Promise<{ readonly session: TikTokShopOAuthSession; readonly headers: Headers }>;
  refresh(input: { readonly refreshToken: string }): Promise<TikTokShopTokenSet>;
}

export interface TikTokShopOAuthConfig {
  readonly runtime: TikTokShopRuntimeConfig;
  readonly serviceId: string;
  readonly authorizeBaseUrl?: string;
  readonly usAuthorizeBaseUrl?: string;
}

interface TokenEnvelope {
  readonly code?: number;
  readonly message?: string;
  readonly request_id?: string;
  readonly data?: unknown;
}

async function tokenRequest(
  runtime: TikTokShopRuntimeConfig,
  path: string,
  query: Readonly<Record<string, string>>,
): Promise<TikTokShopTokenSet> {
  const url = new URL(path, runtime.authBaseUrl);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), runtime.timeoutMs);
  let response: Response;
  try {
    response = await runtime.fetch(url, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
  } catch (error) {
    throw new AppError(
      error instanceof Error && error.name === "AbortError"
        ? "dependency_timeout"
        : "dependency_failed",
      {
        cause: error,
        context: { provider: "tiktok", operation: "oauth.token" },
      },
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new AppError("rate_limited", {
      context: { provider: "tiktok", operation: "oauth.token" },
    });
  }
  if (response.status === 401 || response.status === 403) {
    throw new AppError("unauthenticated", {
      context: {
        provider: "tiktok",
        operation: "oauth.token",
        status: response.status,
      },
    });
  }
  if (!response.ok) {
    throw new AppError("dependency_failed", {
      context: {
        provider: "tiktok",
        operation: "oauth.token",
        status: response.status,
      },
    });
  }

  let envelope: TokenEnvelope;
  try {
    envelope = (await response.json()) as TokenEnvelope;
  } catch (error) {
    throw new AppError("dependency_failed", {
      cause: error,
      context: {
        provider: "tiktok",
        operation: "oauth.token",
        reason: "invalid_json",
      },
    });
  }

  if (envelope.code !== 0) {
    throw new AppError("dependency_failed", {
      context: {
        provider: "tiktok",
        operation: "oauth.token",
        providerCode: envelope.code ?? null,
        providerMessage: envelope.message?.slice(0, 300) ?? null,
        requestId: envelope.request_id ?? null,
      },
    });
  }

  const parsed = TokenResponseSchema.safeParse(envelope.data);
  if (!parsed.success) {
    throw new AppError("dependency_failed", {
      cause: parsed.error,
      context: {
        provider: "tiktok",
        operation: "oauth.token",
        reason: "invalid_token_response",
      },
    });
  }

  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    expiresAt: new Date(
      parsed.data.access_token_expire_in * 1000,
    ).toISOString(),
    scope: parsed.data.granted_scopes.join(","),
  };
}

export async function exchangeTikTokShopAuthorizationCode(
  runtime: TikTokShopRuntimeConfig,
  code: string,
): Promise<TikTokShopTokenSet> {
  return tokenRequest(runtime, "/api/v2/token/get", {
    app_key: runtime.appKey,
    app_secret: runtime.appSecret,
    auth_code: code,
    grant_type: "authorized_code",
  });
}

export async function refreshTikTokShopToken(
  runtime: TikTokShopRuntimeConfig,
  refreshToken: string,
): Promise<TikTokShopTokenSet> {
  return tokenRequest(runtime, "/api/v2/token/refresh", {
    app_key: runtime.appKey,
    app_secret: runtime.appSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
}

export async function fetchTikTokShopAuthorizedShops(
  runtime: TikTokShopRuntimeConfig,
  accessToken: string,
) {
  const data = await tikTokShopRequest(runtime, {
    operation: "authorization.shops",
    method: "GET",
    path: "/authorization/202309/shops",
    accessToken,
  });
  const parsed = AuthorizedShopsSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError("dependency_failed", {
      cause: parsed.error,
      context: {
        provider: "tiktok",
        operation: "authorization.shops",
        reason: "invalid_response",
      },
    });
  }
  return parsed.data.shops;
}

export function createTikTokShopOAuthConnector(
  config: TikTokShopOAuthConfig,
): TikTokShopOAuthConnector {
  const authorizeBaseUrl =
    config.authorizeBaseUrl ?? TIKTOK_SHOP_AUTHORIZE_BASE_URL;
  const usAuthorizeBaseUrl =
    config.usAuthorizeBaseUrl ?? TIKTOK_SHOP_US_AUTHORIZE_BASE_URL;

  return {
    begin(input) {
      const url = new URL(
        "/open/authorize",
        input.useUsDomain ? usAuthorizeBaseUrl : authorizeBaseUrl,
      );
      url.searchParams.set("service_id", config.serviceId);
      url.searchParams.set("state", input.state);
      return url.toString();
    },

    async callback(input) {
      const tokens = await exchangeTikTokShopAuthorizationCode(
        config.runtime,
        input.code,
      );
      const shops = await fetchTikTokShopAuthorizedShops(
        config.runtime,
        tokens.accessToken,
      );
      const shop = shops.find((entry) => entry.id === input.shopId);
      if (!shop || !shop.cipher) {
        throw new AppError("dependency_failed", {
          context: {
            provider: "tiktok",
            operation: "oauth.callback",
            reason: "shop_not_authorized",
            shopId: input.shopId,
          },
        });
      }

      return {
        session: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
          scope: tokens.scope,
          shopId: shop.id,
          shopName: shop.name,
          shopCipher: shop.cipher,
        },
        headers: new Headers(),
      };
    },

    async refresh(input) {
      return refreshTikTokShopToken(config.runtime, input.refreshToken);
    },
  };
}
