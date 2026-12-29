import { AppError } from "@repo/domain";
import type {
  DistanceInput,
  DistanceService,
} from "@repo/application/v1";
import type { ShippingAddressRecord } from "@repo/domain";
import { z } from "zod";
import type { MapboxRuntimeConfig } from "./config";

const GeocodeResponseSchema = z.object({
  features: z.array(z.object({ center: z.array(z.number()).length(2) })),
});

const MatrixResponseSchema = z.object({
  distances: z.array(z.array(z.number())),
});

async function mapboxFetch(
  runtime: MapboxRuntimeConfig,
  url: URL,
  operation: string,
): Promise<unknown> {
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
      { cause: error, context: { provider: "mapbox", operation } },
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new AppError("rate_limited", {
      context: { provider: "mapbox", operation },
    });
  }
  if (response.status === 401 || response.status === 403) {
    throw new AppError("unauthenticated", {
      context: { provider: "mapbox", operation },
    });
  }
  if (!response.ok) {
    throw new AppError("dependency_failed", {
      context: { provider: "mapbox", operation, status: response.status },
    });
  }
  try {
    return await response.json();
  } catch (error) {
    throw new AppError("dependency_failed", {
      cause: error,
      context: { provider: "mapbox", operation, reason: "invalid_json" },
    });
  }
}

function query(address: ShippingAddressRecord): string {
  return [
    address.line1,
    address.line2,
    address.city,
    address.region,
    address.postalCode,
    address.countryCode,
  ]
    .filter((part) => part !== null && part.length > 0)
    .join(", ");
}

export function createMapboxDistanceService(
  runtime: MapboxRuntimeConfig,
): DistanceService {
  async function geocode(address: ShippingAddressRecord): Promise<[number, number]> {
    const url = new URL(
      `/geocoding/v5/mapbox.places/${encodeURIComponent(query(address))}.json`,
      runtime.apiBaseUrl,
    );
    url.searchParams.set("limit", "1");
    // Constrain results to the address's country: without this an ambiguous
    // street/city can resolve to another country entirely.
    url.searchParams.set("country", address.countryCode.toLowerCase());
    url.searchParams.set("access_token", runtime.accessToken);

    const data = await mapboxFetch(runtime, url, "geocode");
    const parsed = GeocodeResponseSchema.safeParse(data);
    if (!parsed.success || parsed.data.features.length === 0) {
      throw new AppError("dependency_failed", {
        cause: parsed.success ? undefined : parsed.error,
        context: { provider: "mapbox", operation: "geocode", reason: "no_features" },
      });
    }
    const center = parsed.data.features[0]!.center;
    return [center[0]!, center[1]!];
  }

  return {
    async distance(input: DistanceInput) {
      const [originLon, originLat] = await geocode(input.origin);
      const [destinationLon, destinationLat] = await geocode(input.destination);

      const coordinates = `${originLon},${originLat};${destinationLon},${destinationLat}`;
      const url = new URL(
        `/directions-matrix/v1/mapbox/driving/${coordinates}`,
        runtime.apiBaseUrl,
      );
      url.searchParams.set("annotations", "distance");
      url.searchParams.set("access_token", runtime.accessToken);

      const data = await mapboxFetch(runtime, url, "directions-matrix");
      const parsed = MatrixResponseSchema.safeParse(data);
      const meters = parsed.success
        ? parsed.data.distances[0]?.[1]
        : undefined;
      if (!parsed.success || typeof meters !== "number" || !Number.isFinite(meters)) {
        throw new AppError("dependency_failed", {
          cause: parsed.success ? undefined : parsed.error,
          context: {
            provider: "mapbox",
            operation: "directions-matrix",
            reason: "no_distance",
          },
        });
      }
      return { km: Math.round((meters / 1000) * 100) / 100 };
    },
  };
}
