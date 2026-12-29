import type { ShippingRateRecord } from "@repo/domain";
import type { ShippingAddressRecord } from "@repo/domain";
import type { ShippoRate, ShippoTrack } from "./provider-schema";

export interface ShippoAddressPayload {
  readonly name: string;
  readonly street1: string;
  readonly street2: string | null;
  readonly city: string;
  readonly state: string | null;
  readonly zip: string;
  readonly country: string;
  readonly phone: string | null;
  readonly email: string | null;
}

export function toShippoAddress(
  address: ShippingAddressRecord,
): ShippoAddressPayload {
  return {
    name: address.name,
    street1: address.line1,
    street2: address.line2,
    city: address.city,
    state: address.region,
    zip: address.postalCode,
    country: address.countryCode,
    phone: address.phone,
    email: address.email,
  };
}

export function toRateRecords(rates: readonly ShippoRate[]): ShippingRateRecord[] {
  return rates.map((rate) => ({
    rateId: rate.object_id,
    carrier: rate.provider,
    service: rate.servicelevel?.name ?? rate.servicelevel?.token ?? rate.provider,
    amountCents: rate.amount,
    currency: rate.currency,
    estimatedDays: rate.estimated_days ?? null,
  }));
}

const DELIVERED_STATUSES = new Set(["DELIVERED"]);
const EXCEPTION_STATUSES = new Set(["FAILURE"]);

export function toTrackingStatus(track: ShippoTrack): "in_transit" | "delivered" | "exception" {
  const status = track.tracking_status?.status?.toUpperCase() ?? "UNKNOWN";
  if (DELIVERED_STATUSES.has(status)) return "delivered";
  if (EXCEPTION_STATUSES.has(status)) return "exception";
  return "in_transit";
}
