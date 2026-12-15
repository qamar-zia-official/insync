import type { ShippingAddressRecord, ShippingRateRecord } from "@repo/domain";

export type TrackingStatus = "in_transit" | "delivered" | "exception";

export interface QuoteShipmentInput {
  readonly origin: ShippingAddressRecord;
  readonly destination: ShippingAddressRecord;
}

export interface PurchaseLabelInput {
  readonly rateId: string;
  readonly carrier: string;
  readonly service: string;
}

export interface PurchaseLabelResult {
  readonly trackingNumber: string;
  readonly trackingUrl: string | null;
}

export interface FetchTrackingInput {
  readonly carrier: string;
  readonly trackingNumber: string;
}

export interface ShippingProvider {
  quote(input: QuoteShipmentInput): Promise<readonly ShippingRateRecord[]>;
  purchaseLabel(
    input: PurchaseLabelInput,
  ): Promise<PurchaseLabelResult>;
  fetchTracking(
    input: FetchTrackingInput,
  ): Promise<TrackingStatus>;
}
