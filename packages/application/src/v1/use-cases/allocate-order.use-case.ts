import type {
  FulfillmentGroupRecord,
  FulfillmentPlanRecord,
  OrderRecord,
} from "@repo/domain";
import { AppError } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { DistanceService } from "../ports/distance-service.port";
import type { Logger } from "../ports/logger.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type {
  WarehouseManagementSystem,
  WmsAvailability,
} from "../ports/warehouse-management-system.port";
import type { WarehouseRepository } from "../ports/warehouse.repository.port";

export interface AllocateOrderDeps {
  readonly orders: OrderRepository;
  readonly warehouses: WarehouseRepository;
  readonly wms: WarehouseManagementSystem;
  readonly distances: DistanceService | null;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface AllocateOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly actor: string;
}

export type AllocateOrderOutcome =
  | {
      readonly kind: "allocated";
      readonly order: OrderRecord;
      readonly groups: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "invalid_status"; readonly status: string }
  | { readonly kind: "allocation_failed"; readonly reason: string };

export type AllocateOrder = (
  input: AllocateOrderInput,
) => Promise<AllocateOrderOutcome>;

interface WarehouseAvailability {
  readonly warehouseId: string;
  readonly distanceKm: number | null;
  readonly available: Readonly<Record<string, number>>;
}

async function fetchAvailability(
  deps: AllocateOrderDeps,
  warehouseId: string,
  skus: readonly string[],
): Promise<WmsAvailability> {
  const uniqueSkus = [...new Set(skus)];
  try {
    return await deps.wms.fetchAvailability({ warehouseId, skus: uniqueSkus });
  } catch (error) {
    deps.logger.warn("order.allocate.availability_failed", {
      organizationId: undefined,
      warehouseId,
      error: error instanceof AppError ? error.code : "unknown",
    });
    return { warehouseId, available: {} };
  }
}

function canFulfillCompletely(
  items: OrderRecord["items"],
  available: Readonly<Record<string, number>>,
): boolean {
  return items.every((item) => (available[item.sku] ?? 0) >= item.quantity);
}

function greedySplit(
  items: OrderRecord["items"],
  warehouses: readonly WarehouseAvailability[],
): FulfillmentGroupRecord[] | null {
  const remaining = new Map<string, number>(
    items.map((item) => [item.sku, item.quantity]),
  );
  const allocated = new Map<string, Map<string, number>>();
  const groups = new Map<string, number>();
  const groupOrder: string[] = [];

  for (const warehouse of warehouses) {
    const taken = new Map<string, number>();
    for (const [sku, quantity] of remaining) {
      if (quantity <= 0) continue;
      const available = warehouse.available[sku] ?? 0;
      const quantityTaken = Math.min(quantity, available);
      if (quantityTaken <= 0) continue;
      taken.set(sku, quantityTaken);
      remaining.set(sku, quantity - quantityTaken);
    }
    if (taken.size === 0) continue;
    groups.set(warehouse.warehouseId, groups.size);
    groupOrder.push(warehouse.warehouseId);
    allocated.set(warehouse.warehouseId, taken);
  }

  if ([...remaining.values()].some((quantity) => quantity > 0)) return null;

  return groupOrder.map((warehouseId, index) => ({
    index,
    warehouseId,
    items: [...allocated.get(warehouseId)!.entries()].map(
      ([sku, quantity]) => ({ sku, quantity }),
    ),
    wmsOrderId: null,
  }));
}

export function createAllocateOrder(deps: AllocateOrderDeps): AllocateOrder {
  return async function allocateOrder(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };
    if (order.status !== "received") {
      return { kind: "invalid_status", status: order.status };
    }

    const warehouses = (await deps.warehouses.list(input.organizationId)).filter(
      (warehouse) => warehouse.active,
    );
    if (warehouses.length === 0) {
      deps.logger.warn("order.allocate.no_warehouses", {
        organizationId: input.organizationId,
        orderId: order.id,
      });
      return { kind: "allocation_failed", reason: "no_active_warehouses" };
    }

    const candidates: WarehouseAvailability[] = [];
    for (const warehouse of warehouses) {
      const availability = await fetchAvailability(
        deps,
        warehouse.id,
        order.items.map((item) => item.sku),
      );
      let distanceKm: number | null = null;
      if (deps.distances) {
        try {
          const result = await deps.distances.distance({
            origin: warehouse.address,
            destination: order.shippingAddress,
          });
          distanceKm = result.km;
        } catch (error) {
          deps.logger.warn("order.allocate.distance_failed", {
            organizationId: input.organizationId,
            orderId: order.id,
            warehouseId: warehouse.id,
            error: error instanceof AppError ? error.code : "unknown",
          });
        }
      }
      candidates.push({
        warehouseId: warehouse.id,
        distanceKm,
        available: availability.available,
      });
    }

    const complete = candidates
      .filter((candidate) =>
        canFulfillCompletely(order.items, candidate.available),
      )
      .map((candidate) => {
        const groups: FulfillmentGroupRecord[] = [
          {
            index: 0,
            warehouseId: candidate.warehouseId,
            items: order.items.map((item) => ({
              sku: item.sku,
              quantity: item.quantity,
            })),
            wmsOrderId: null,
          },
        ];
        return { groups, distanceKm: candidate.distanceKm };
      });

    const orderedCandidates = [...candidates].sort((left, right) => {
      const leftDistance = left.distanceKm ?? Number.POSITIVE_INFINITY;
      const rightDistance = right.distanceKm ?? Number.POSITIVE_INFINITY;
      return leftDistance - rightDistance;
    });
    const splitGroups = deps.distances
      ? greedySplit(order.items, orderedCandidates)
      : null;

    const options: {
      readonly groups: readonly FulfillmentGroupRecord[];
      readonly distanceKm: number | null;
    }[] = [...complete];
    if (splitGroups) {
      const splitDistance = splitGroups.reduce(
        (sum, group) =>
          sum +
          (orderedCandidates.find(
            (candidate) => candidate.warehouseId === group.warehouseId,
          )?.distanceKm ?? 0),
        0,
      );
      options.push({ groups: splitGroups, distanceKm: splitDistance });
    }

    if (options.length === 0) {
      deps.logger.warn("order.allocate.insufficient_stock", {
        organizationId: input.organizationId,
        orderId: order.id,
      });
      return { kind: "allocation_failed", reason: "insufficient_stock" };
    }

    options.sort((left, right) => {
      if (left.groups.length !== right.groups.length) {
        return left.groups.length - right.groups.length;
      }
      const leftDistance = left.distanceKm ?? Number.POSITIVE_INFINITY;
      const rightDistance = right.distanceKm ?? Number.POSITIVE_INFINITY;
      return leftDistance - rightDistance;
    });

    const plan: FulfillmentPlanRecord = {
      groups: options[0]!.groups.map((group, index) => ({
        ...group,
        index,
      })),
    };

    const updated = await deps.orders.savePlan({
      organizationId: input.organizationId,
      orderId: order.id,
      plan,
    });
    if (!updated) {
      return { kind: "invalid_status", status: order.status };
    }

    await deps.orders.appendEvent({
      organizationId: input.organizationId,
      orderId: order.id,
      type: "allocated",
      fromStatus: updated.status,
      toStatus: updated.status,
      message: `${plan.groups.length} group(s): ${plan.groups
        .map((group) => group.warehouseId)
        .join(", ")}`,
      actor: input.actor,
      at: deps.clock.now().toISOString(),
    });

    deps.logger.info("order.allocated", {
      organizationId: input.organizationId,
      orderId: order.id,
      groups: plan.groups.length,
    });

    return {
      kind: "allocated",
      order: updated,
      groups: plan.groups.length,
    };
  };
}
