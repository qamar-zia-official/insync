export const SHIPPO_API_BASE_URL = "https://api.goshippo.com";

export interface ShippoParcelConfig {
  readonly weightLb: number;
  readonly lengthIn: number;
  readonly widthIn: number;
  readonly heightIn: number;
}

export interface ShippoRuntimeConfig {
  readonly token: string;
  readonly apiBaseUrl: string;
  readonly parcel: ShippoParcelConfig;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
}

export interface ShippoRuntimeOverrides {
  readonly apiBaseUrl?: string;
  readonly parcel?: Partial<ShippoParcelConfig>;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

const DEFAULT_PARCEL: ShippoParcelConfig = {
  weightLb: 2,
  lengthIn: 10,
  widthIn: 8,
  heightIn: 4,
};

export function createShippoRuntime(
  token: string,
  overrides: ShippoRuntimeOverrides = {},
): ShippoRuntimeConfig {
  return {
    token,
    apiBaseUrl: overrides.apiBaseUrl ?? SHIPPO_API_BASE_URL,
    parcel: { ...DEFAULT_PARCEL, ...overrides.parcel },
    fetch: overrides.fetch ?? globalThis.fetch.bind(globalThis),
    timeoutMs: overrides.timeoutMs ?? 15_000,
  };
}
