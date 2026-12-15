import { describe, expect, test } from "bun:test";
import { createMapboxRuntime } from "./config";
import { createMapboxDistanceService } from "./distance-service";

function runtimeWith(
  fetchImpl: (input: URL | RequestInfo) => Promise<Response>,
) {
  return createMapboxRuntime("mapbox-token", {
    fetch: fetchImpl as unknown as typeof fetch,
    timeoutMs: 1000,
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const origin = {
  name: "Warehouse",
  line1: "10 Depot Road",
  line2: null,
  city: "London",
  region: null,
  postalCode: "E1 1AA",
  countryCode: "GB",
  phone: null,
  email: null,
};
const destination = { ...origin, name: "Ada", line1: "2 Home Road" };

describe("Mapbox distance service", () => {
  test("geocodes both addresses and returns the driving distance in km", async () => {
    const paths: string[] = [];
    const service = createMapboxDistanceService(
      runtimeWith(async (input) => {
        const url = new URL(input.toString());
        paths.push(url.pathname);
        if (url.pathname.startsWith("/geocoding")) {
          return jsonResponse({
            features: [{ center: [-0.05, 51.5] }],
          });
        }
        return jsonResponse({ distances: [[0, 12500]] });
      }),
    );

    const result = await service.distance({ origin, destination });

    expect(result.km).toBe(12.5);
    expect(paths[0]?.startsWith("/geocoding/v5/mapbox.places/")).toBe(true);
    expect(paths[1]?.startsWith("/geocoding/v5/mapbox.places/")).toBe(true);
    expect(paths[2]?.startsWith("/directions-matrix/v1/mapbox/driving/")).toBe(
      true,
    );
  });

  test("fails when geocoding finds no features", async () => {
    const service = createMapboxDistanceService(
      runtimeWith(async () => jsonResponse({ features: [] })),
    );

    expect(service.distance({ origin, destination })).rejects.toMatchObject({
      code: "dependency_failed",
    });
  });

  test("fails when the matrix has no distance", async () => {
    const service = createMapboxDistanceService(
      runtimeWith(async (input) => {
        const url = new URL(input.toString());
        if (url.pathname.startsWith("/geocoding")) {
          return jsonResponse({ features: [{ center: [0, 0] }] });
        }
        return jsonResponse({ distances: [[null]] });
      }),
    );

    expect(service.distance({ origin, destination })).rejects.toMatchObject({
      code: "dependency_failed",
    });
  });
});
