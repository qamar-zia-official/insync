import { describe, expect, test } from "bun:test";
import { createShippoRuntime } from "./config";
import { createShippoShippingProvider } from "./shipping-adapter";

const TOKEN = "test-token";

function runtimeWith(
  fetchImpl: (input: URL | RequestInfo) => Promise<Response>,
) {
  return createShippoRuntime(TOKEN, {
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

describe("Shippo shipping provider", () => {
  test("quotes rates and maps them to neutral records", async () => {
    const requests: URL[] = [];
    const provider = createShippoShippingProvider(
      runtimeWith(async (input) => {
        requests.push(new URL(input.toString()));
        return jsonResponse({
          rates: [
            {
              object_id: "rate-1",
              amount: "5.00",
              currency: "USD",
              provider: "USPS",
              servicelevel: { name: "Ground", token: "usps_ground" },
              estimated_days: 5,
            },
            {
              object_id: "rate-2",
              amount: 12.5,
              currency: "USD",
              provider: "UPS",
              servicelevel: { name: "Next Day", token: "ups_next_day" },
              estimated_days: 1,
            },
          ],
        });
      }),
    );

    const rates = await provider.quote({ origin, destination });

    expect(rates).toHaveLength(2);
    expect(rates[0]).toEqual({
      rateId: "rate-1",
      carrier: "USPS",
      service: "Ground",
      amountCents: 500,
      currency: "USD",
      estimatedDays: 5,
    });
    expect(rates[1]?.amountCents).toBe(1250);
    expect(requests[0]?.pathname).toBe("/shipments");
    expect(requests[0]?.host).toBe("api.goshippo.com");
  });

  test("purchases a label and returns tracking details", async () => {
    const provider = createShippoShippingProvider(
      runtimeWith(async (input) => {
        const url = new URL(input.toString());
        if (url.pathname !== "/transactions") {
          throw new Error(`unexpected path ${url.pathname}`);
        }
        return jsonResponse({
          object_id: "transaction-1",
          status: "SUCCESS",
          tracking_number: "TRACK123",
          label_url: "https://labels.example/transaction-1.pdf",
        });
      }),
    );

    const label = await provider.purchaseLabel({
      rateId: "rate-1",
      carrier: "USPS",
      service: "Ground",
    });
    expect(label.trackingNumber).toBe("TRACK123");
    expect(label.trackingUrl).toBe("https://labels.example/transaction-1.pdf");
  });

  test("rejects a failed label purchase", async () => {
    const provider = createShippoShippingProvider(
      runtimeWith(async () =>
        jsonResponse({
          object_id: "transaction-1",
          status: "ERROR",
        }),
      ),
    );

    expect(
      provider.purchaseLabel({
        rateId: "rate-1",
        carrier: "USPS",
        service: "Ground",
      }),
    ).rejects.toMatchObject({ code: "dependency_failed" });
  });

  test("maps tracking statuses", async () => {
    const provider = createShippoShippingProvider(
      runtimeWith(async (input) => {
        const url = new URL(input.toString());
        const parts = url.pathname.split("/").filter(Boolean);
        const track = parts[parts.length - 1];
        const status =
          track === "DELIVERED"
            ? "DELIVERED"
            : track === "FAILURE"
              ? "FAILURE"
              : "IN_TRANSIT";
        return jsonResponse({
          tracking_number: "TRACK123",
          carrier: "usps",
          tracking_status: { status },
        });
      }),
    );

    expect(
      await provider.fetchTracking({ carrier: "USPS", trackingNumber: "IN_TRANSIT" }),
    ).toBe("in_transit");
    expect(
      await provider.fetchTracking({ carrier: "USPS", trackingNumber: "DELIVERED" }),
    ).toBe("delivered");
    expect(
      await provider.fetchTracking({ carrier: "USPS", trackingNumber: "FAILURE" }),
    ).toBe("exception");
  });

  test("maps rate limiting and auth errors", async () => {
    const provider = createShippoShippingProvider(
      runtimeWith(async () => jsonResponse({ message: "too many" }, 429)),
    );
    expect(
      provider.quote({ origin, destination }),
    ).rejects.toMatchObject({ code: "rate_limited" });

    const unauthorized = createShippoShippingProvider(
      runtimeWith(async () => jsonResponse({}, 401)),
    );
    expect(
      unauthorized.quote({ origin, destination }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });
});
