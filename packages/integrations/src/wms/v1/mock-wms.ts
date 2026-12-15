import type {
  CancelOrderAtWmsInput,
  CancelOrderAtWmsOutcome,
  SubmitOrderToWmsInput,
  SubmitOrderToWmsOutcome,
  WarehouseManagementSystem,
  WmsAvailability,
  WmsAvailabilityInput,
} from "@repo/application/v1";

export interface MockWmsConfig {
  readonly now?: () => Date;
  readonly rejectWarehouseId?: string;
  /**
   * Seed stock as `warehouseId -> sku -> quantity`. Requested SKUs without an
   * entry fall back to `defaultStock`, so local development works without
   * seeding anything.
   */
  readonly initialStock?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly defaultStock?: number;
}

function wmsOrderIdFor(orderId: string): string {
  return `wms_${orderId}`;
}

export function createMockWms(
  config: MockWmsConfig = {},
): WarehouseManagementSystem {
  const now = config.now ?? (() => new Date());
  const submitted = new Map<string, string>();
  const stock = new Map<string, Map<string, number>>(
    Object.entries(config.initialStock ?? {}).map(
      ([warehouseId, entries]) => [
        warehouseId,
        new Map(Object.entries(entries)),
      ],
    ),
  );
  const defaultStock = config.defaultStock ?? 10;

  return {
    async fetchAvailability(
      input: WmsAvailabilityInput,
    ): Promise<WmsAvailability> {
      const warehouseStock = stock.get(input.warehouseId);
      const available: Record<string, number> = {};
      for (const sku of input.skus) {
        available[sku] = warehouseStock?.get(sku) ?? defaultStock;
      }
      return { warehouseId: input.warehouseId, available };
    },

    async submitOrder(
      input: SubmitOrderToWmsInput,
    ): Promise<SubmitOrderToWmsOutcome> {
      if (
        config.rejectWarehouseId &&
        input.warehouseId === config.rejectWarehouseId
      ) {
        return {
          kind: "rejected",
          reason: `Warehouse ${input.warehouseId} cannot accept the order.`,
        };
      }

      const existing = submitted.get(input.order.id);
      if (existing) {
        return {
          kind: "submitted",
          wmsOrderId: existing,
          submittedAt: now().toISOString(),
        };
      }

      const wmsOrderId = wmsOrderIdFor(input.order.id);
      submitted.set(input.order.id, wmsOrderId);
      return {
        kind: "submitted",
        wmsOrderId,
        submittedAt: now().toISOString(),
      };
    },

    async cancelOrder(
      input: CancelOrderAtWmsInput,
    ): Promise<CancelOrderAtWmsOutcome> {
      if (!submitted.has(input.order.id)) {
        return { kind: "rejected", reason: "unknown_wms_order" };
      }
      submitted.delete(input.order.id);
      return { kind: "cancelled" };
    },
  };
}
