import { AppError } from "@repo/domain";
import type {
  PurchaseLabelInput,
  PurchaseLabelResult,
  QuoteShipmentInput,
  FetchTrackingInput,
  ShippingProvider,
  TrackingStatus,
} from "@repo/application/v1";
import type { ShippingRateRecord } from "@repo/domain";
import type { z } from "zod";
import type { ShippoRuntimeConfig } from "./config";
import { shippoRequest } from "./client";
import {
  ShippoShipmentResponseSchema,
  ShippoTrackSchema,
  ShippoTransactionResponseSchema,
} from "./provider-schema";
import {
  toRateRecords,
  toShippoAddress,
  toTrackingStatus,
} from "./translate";

/**
 * Shippo's track endpoint wants a carrier token (usps, ups, hermes_uk, ...),
 * not the display name that rates carry ("Hermes UK"). Test-mode tokens only
 * accept the `shippo` carrier; live tokens derive the token from the name.
 */
function trackingCarrier(runtime: ShippoRuntimeConfig, carrier: string): string {
  if (runtime.token.startsWith("shippo_test_")) return "shippo";
  const known: Record<string, string> = {
    "hermes uk": "hermes_uk",
    "royal mail": "royal_mail",
    "dhl express": "dhl_express",
    "usps": "usps",
    "ups": "ups",
    "fedex": "fedex",
    "dpd": "dpd",
    "gls": "gls",
  };
  const key = carrier.trim().toLowerCase();
  return (
    known[key] ??
    key.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
  );
}

function parse<T>(schema: z.ZodType<T>, data: unknown, operation: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError("dependency_failed", {
      cause: result.error,
      context: {
        provider: "shippo",
        operation,
        reason: "invalid_response",
        issues: result.error.issues.length,
      },
    });
  }
  return result.data;
}

export function createShippoShippingProvider(
  runtime: ShippoRuntimeConfig,
): ShippingProvider {
  return {
    async quote(input: QuoteShipmentInput): Promise<readonly ShippingRateRecord[]> {
      const data = await shippoRequest(runtime, {
        operation: "shipments.create",
        method: "POST",
        path: "/shipments",
        body: {
          address_from: toShippoAddress(input.origin),
          address_to: toShippoAddress(input.destination),
          parcels: [
            {
              weight: runtime.parcel.weightLb.toString(),
              mass_unit: "lb",
              length: runtime.parcel.lengthIn.toString(),
              width: runtime.parcel.widthIn.toString(),
              height: runtime.parcel.heightIn.toString(),
              distance_unit: "in",
            },
          ],
          async: false,
          object_purpose: "PURCHASE",
        },
      });
      const shipment = parse(
        ShippoShipmentResponseSchema,
        data,
        "shipments.create",
      );
      return toRateRecords(shipment.rates);
    },

    async purchaseLabel(
      input: PurchaseLabelInput,
    ): Promise<PurchaseLabelResult> {
      const data = await shippoRequest(runtime, {
        operation: "transactions.create",
        method: "POST",
        path: "/transactions",
        body: {
          rate: input.rateId,
          label_file_type: "PDF",
          async: false,
        },
      });
      const transaction = parse(
        ShippoTransactionResponseSchema,
        data,
        "transactions.create",
      );
      if (transaction.status !== "SUCCESS") {
        throw new AppError("dependency_failed", {
          context: {
            provider: "shippo",
            operation: "transactions.create",
            reason: "label_purchase_failed",
            status: transaction.status,
          },
        });
      }
      if (!transaction.tracking_number) {
        throw new AppError("dependency_failed", {
          context: {
            provider: "shippo",
            operation: "transactions.create",
            reason: "missing_tracking_number",
          },
        });
      }
      return {
        trackingNumber: transaction.tracking_number,
        trackingUrl: transaction.label_url ?? transaction.tracking_url ?? null,
      };
    },

    async fetchTracking(input: FetchTrackingInput): Promise<TrackingStatus> {
      const carrier = encodeURIComponent(
        trackingCarrier(runtime, input.carrier),
      );
      const trackingNumber = encodeURIComponent(input.trackingNumber);
      const data = await shippoRequest(runtime, {
        operation: "tracks.get",
        method: "GET",
        path: `/tracks/${carrier}/${trackingNumber}`,
      });
      const track = parse(ShippoTrackSchema, data, "tracks.get");
      return toTrackingStatus(track);
    },
  };
}
