import type { OrderRecord } from "@repo/domain";
import { describeFault } from "../errors";
import type { Clock } from "../ports/clock.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { Logger } from "../ports/logger.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type { WarehouseManagementSystem } from "../ports/warehouse-management-system.port";

export interface CancelOrderDeps {
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly wms: WarehouseManagementSystem;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface CancelOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly reason: string | null;
  readonly actor: string;
}

export type CancelOrderOutcome =
  | { readonly kind: "cancelled"; readonly order: OrderRecord }
  | { readonly kind: "already_cancelled"; readonly order: OrderRecord }
  | { readonly kind: "not_found" }
  | { readonly kind: "invalid_status"; readonly status: string }
  | {
      readonly kind: "wms_rejected";
      readonly order: OrderRecord;
      readonly reason: string;
    }
  | {
      readonly kind: "wms_failed";
      readonly order: OrderRecord;
      readonly error: string;
    };

export type CancelOrder = (
  input: CancelOrderInput,
) => Promise<CancelOrderOutcome>;

export function createCancelOrder(deps: CancelOrderDeps): CancelOrder {
  return async function cancelOrder(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };
    if (order.status === "cancelled") {
      return { kind: "already_cancelled", order };
    }
    if (
      order.status === "delivered" ||
      order.status === "failed"
    ) {
      return { kind: "invalid_status", status: order.status };
    }

    if (order.wmsOrderId) {
      try {
        const outcome = await deps.wms.cancelOrder({
          order,
          reason: input.reason ?? "cancelled_by_operator",
        });
        if (outcome.kind === "rejected") {
          await deps.exceptions.create({
            organizationId: input.organizationId,
            orderId: order.id,
            type: "cancellation_failed",
            message: outcome.reason,
            details: { wmsOrderId: order.wmsOrderId },
            createdAt: deps.clock.now().toISOString(),
          });
          return {
            kind: "wms_rejected",
            order,
            reason: outcome.reason,
          };
        }
      } catch (error) {
        const errorCode = describeFault(error);
        await deps.exceptions.create({
          organizationId: input.organizationId,
          orderId: order.id,
          type: "cancellation_failed",
          message: errorCode,
          details: {
            wmsOrderId: order.wmsOrderId,
            operation: "cancel",
          },
          createdAt: deps.clock.now().toISOString(),
        });
        return { kind: "wms_failed", order, error: errorCode };
      }
    }

    const cancelledAt = deps.clock.now().toISOString();
    const updated = await deps.orders.transition({
      organizationId: input.organizationId,
      orderId: order.id,
      from: [order.status],
      to: "cancelled",
      at: cancelledAt,
    });
    if (!updated) {
      const current = await deps.orders.findById(
        input.organizationId,
        order.id,
      );
      if (current?.status === "cancelled") {
        return { kind: "already_cancelled", order: current };
      }
      return { kind: "invalid_status", status: current?.status ?? order.status };
    }

    await deps.orders.appendEvent({
      organizationId: input.organizationId,
      orderId: order.id,
      type: "cancelled",
      fromStatus: order.status,
      toStatus: "cancelled",
      message: input.reason,
      actor: input.actor,
      at: cancelledAt,
    });

    deps.logger.info("order.cancelled", {
      organizationId: input.organizationId,
      orderId: order.id,
      fromStatus: order.status,
    });

    return { kind: "cancelled", order: updated };
  };
}
