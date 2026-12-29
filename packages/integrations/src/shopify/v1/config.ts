import type { ChannelScope } from "@repo/domain";

/**
 * Shopify API version pinned for the V1 connector. Bumping this is a
 * deliberate contract change, not a routine dependency update.
 */
export const SHOPIFY_API_VERSION = "2026-10";

export const SHOPIFY_DEFAULT_SCOPES = [
  "read_orders",
  "read_products",
  "read_inventory",
  "write_inventory",
  "read_locations",
  "write_webhooks",
] as const;

export interface ShopifyCredentials {
  /** Canonical `*.myshopify.com` shop domain (the channel's external id). */
  readonly shop: string;
  readonly accessToken: string;
}

/**
 * Credentials are resolved outside the integration so this package never
 * depends on persistence. The API composition root wires this to the database.
 */
export interface ShopifyCredentialsResolver {
  get(scope: ChannelScope): Promise<ShopifyCredentials | null>;
}

export interface ShopifyRuntimeConfig {
  readonly apiVersion: string;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
}

export const SHOPIFY_DEFAULT_RUNTIME: ShopifyRuntimeConfig = {
  apiVersion: SHOPIFY_API_VERSION,
  fetch: globalThis.fetch.bind(globalThis),
  timeoutMs: 15_000,
};

export function normalizeShopDomain(shop: string): string {
  return shop.trim().toLowerCase();
}
