import type { OrderRecord } from "@repo/domain";

export interface SubmitOrderToWmsInput {
  readonly order: OrderRecord;
  readonly warehouseId: string;
}

export type SubmitOrderToWmsOutcome =
  | {
      readonly kind: "submitted";
      readonly wmsOrderId: string;
      readonly submittedAt: string;
    }
  | { readonly kind: "rejected"; readonly reason: string };

export interface CancelOrderAtWmsInput {
  readonly order: OrderRecord;
  readonly reason: string;
}

export type CancelOrderAtWmsOutcome =
  | { readonly kind: "cancelled" }
  | { readonly kind: "rejected"; readonly reason: string };

export interface WmsAvailabilityInput {
  readonly warehouseId: string;
  readonly skus: readonly string[];
}

export interface WmsAvailability {
  readonly warehouseId: string;
  readonly available: Readonly<Record<string, number>>;
}

export interface WarehouseManagementSystem {
  submitOrder(input: SubmitOrderToWmsInput): Promise<SubmitOrderToWmsOutcome>;
  cancelOrder(input: CancelOrderAtWmsInput): Promise<CancelOrderAtWmsOutcome>;
  fetchAvailability(
    input: WmsAvailabilityInput,
  ): Promise<WmsAvailability>;
}
