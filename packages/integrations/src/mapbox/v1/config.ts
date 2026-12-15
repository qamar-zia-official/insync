export const MAPBOX_API_BASE_URL = "https://api.mapbox.com";

export interface MapboxRuntimeConfig {
  readonly accessToken: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
}

export interface MapboxRuntimeOverrides {
  readonly apiBaseUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

export function createMapboxRuntime(
  accessToken: string,
  overrides: MapboxRuntimeOverrides = {},
): MapboxRuntimeConfig {
  return {
    accessToken,
    apiBaseUrl: overrides.apiBaseUrl ?? MAPBOX_API_BASE_URL,
    fetch: overrides.fetch ?? globalThis.fetch.bind(globalThis),
    timeoutMs: overrides.timeoutMs ?? 15_000,
  };
}
