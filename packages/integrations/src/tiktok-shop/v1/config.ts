import type { ChannelScope } from "@repo/domain";

export const TIKTOK_SHOP_API_VERSION = "202309";

export const TIKTOK_SHOP_API_BASE_URL = "https://open-api.tiktokglobalshop.com";

export const TIKTOK_SHOP_AUTH_BASE_URL = "https://auth.tiktok-shops.com";

export const TIKTOK_SHOP_AUTHORIZE_BASE_URL =
  "https://services.tiktokshop.com";

export const TIKTOK_SHOP_US_AUTHORIZE_BASE_URL =
  "https://services.us.tiktokshop.com";

export interface TikTokShopCredentials {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAt: string | null;
  readonly scope: string;
}

export interface TikTokShopCredentialsResolver {
  get(scope: ChannelScope): Promise<TikTokShopCredentials | null>;
  save?(
    scope: ChannelScope,
    credentials: TikTokShopCredentials,
  ): Promise<void>;
}

export interface TikTokShopRuntimeConfig {
  readonly appKey: string;
  readonly appSecret: string;
  readonly apiBaseUrl: string;
  readonly authBaseUrl: string;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
  readonly now: () => Date;
}

export interface TikTokShopRuntimeOverrides {
  readonly apiBaseUrl?: string;
  readonly authBaseUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly now?: () => Date;
}

export function createTikTokShopRuntime(
  appKey: string,
  appSecret: string,
  overrides: TikTokShopRuntimeOverrides = {},
): TikTokShopRuntimeConfig {
  return {
    appKey,
    appSecret,
    apiBaseUrl: overrides.apiBaseUrl ?? TIKTOK_SHOP_API_BASE_URL,
    authBaseUrl: overrides.authBaseUrl ?? TIKTOK_SHOP_AUTH_BASE_URL,
    fetch: overrides.fetch ?? globalThis.fetch.bind(globalThis),
    timeoutMs: overrides.timeoutMs ?? 15_000,
    now: overrides.now ?? (() => new Date()),
  };
}

export function normalizeTikTokShopId(value: string): string {
  return value.trim();
}
