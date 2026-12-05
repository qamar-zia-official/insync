import "@shopify/shopify-api/adapters/web-api";
import { ApiVersion, shopifyApi, type Shopify } from "@shopify/shopify-api";
import { AppError } from "@repo/domain";
import { normalizeShopDomain, SHOPIFY_DEFAULT_SCOPES } from "./config";

const SHOP_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

export interface ShopifyOAuthConfig {
  readonly apiKey: string;
  readonly apiSecretKey: string;
  readonly appHost: string;
  readonly scopes?: readonly string[];
  readonly apiVersion?: ApiVersion;
}

export interface ShopifyOAuthSession {
  readonly shop: string;
  readonly accessToken: string;
  readonly scope: string;
  readonly refreshToken: string | null;
  readonly expiresAt: string | null;
}

export interface ShopifyOAuthConnector {
  begin(input: {
    readonly shop: string;
    readonly callbackPath: string;
    readonly rawRequest: Request;
  }): Promise<Response>;
  callback(input: { readonly rawRequest: Request }): Promise<{
    readonly session: ShopifyOAuthSession;
    readonly headers: Headers;
  }>;
}

export function assertShopDomain(shop: string): string {
  const normalized = normalizeShopDomain(shop);
  if (!SHOP_DOMAIN_PATTERN.test(normalized)) {
    console.log("Invalid shop");
    throw new AppError("validation_failed", {
      context: { reason: "invalid_shop_domain" },
    });
  }
  return normalized;
}

export function createShopifyOAuthConnector(
  config: ShopifyOAuthConfig,
): ShopifyOAuthConnector {
  const shopify: Shopify = shopifyApi({
    apiKey: config.apiKey,
    apiSecretKey: config.apiSecretKey,
    apiVersion: config.apiVersion ?? ApiVersion.October26,
    hostName: config.appHost,
    isEmbeddedApp: false,
    scopes: [...(config.scopes ?? SHOPIFY_DEFAULT_SCOPES)],
  });

  return {
    async begin(input) {
      const shop = assertShopDomain(input.shop);
      const response = await shopify.auth.begin({
        shop,
        callbackPath: input.callbackPath,
        isOnline: false,
        rawRequest: input.rawRequest,
      });
      return response as Response;
    },

    async callback(input) {
      const result = await shopify.auth.callback({
        rawRequest: input.rawRequest,
      });
      const shop = assertShopDomain(result.session.shop);
      const accessToken = result.session.accessToken;
      if (!accessToken) {
        throw new AppError("dependency_failed", {
          context: { provider: "shopify", reason: "missing_access_token" },
        });
      }
      return {
        session: {
          shop,
          accessToken,
          scope: result.session.scope ?? "",
          refreshToken: result.session.refreshToken ?? null,
          expiresAt: result.session.expires?.toISOString() ?? null,
        },
        headers: result.headers as Headers,
      };
    },
  };
}
