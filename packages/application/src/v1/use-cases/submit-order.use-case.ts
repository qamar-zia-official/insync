import type { OrderRecord } from "@repo/domain";
import { describeFault } from "../errors";
import type { Clock } from "../ports/clock.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { Logger } from "../ports/logger.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type {
  SubmitOrderToWmsOutcome,
  WarehouseManagementSystem,
} from "../ports/warehouse-management-system.port";

export interface SubmitOrderDeps {
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly wms: WarehouseManagementSystem;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly defaultWarehouseId: string;
}

export interface SubmitOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly warehouseId?: string;
  readonly actor: string;
}

export type SubmitOrderOutcome =
  | { readonly kind: "submitted"; readonly order: OrderRecord }
  | { readonly kind: "already_submitted"; readonly order: OrderRecord }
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

export type SubmitOrder = (
  input: SubmitOrderInput,
) => Promise<SubmitOrderOutcome>;

export function createSubmitOrder(deps: SubmitOrderDeps): SubmitOrder {
  async function failOrder(
    organizationId: string,
    orderId: string,
    type: "wms_rejected" | "wms_failed",
    message: string,
    details: Record<string, string | number | boolean | null>,
    actor: string,
    fallback: OrderRecord,
  ): Promise<SubmitOrderOutcome> {
    const failedAt = deps.clock.now().toISOString();
    const failed = await deps.orders.transition({
      organizationId,
      orderId,
      from: ["received"],
      to: "failed",
      at: failedAt,
    });
    const current = failed ?? fallback;
    await deps.orders.appendEvent({
      organizationId,
      orderId,
      type: "failed",
      fromStatus: "received",
      toStatus: "failed",
      message,
      actor,
      at: failedAt,
    });
    await deps.exceptions.create({
      organizationId,
      orderId,
      type,
      message,
      details,
      createdAt: failedAt,
    });
    deps.logger.warn("order.submit.rejected", {
      organizationId,
      orderId,
      reason: message,
    });
    if (type === "wms_rejected") {
      return { kind: "wms_rejected", order: current, reason: message };
    }
    return { kind: "wms_failed", order: current, error: message };
  }

  async function submitGroups(
    organizationId: string,
    orderId: string,
    actor: string,
    order: OrderRecord,
    groups: readonly {
      readonly index: number;
      readonly warehouseId: string;
      readonly items: readonly { readonly sku: string; readonly quantity: number }[];
      readonly wmsOrderId: string | null;
    }[],
  ): Promise<SubmitOrderOutcome> {
    const itemBySku = new Map(order.items.map((item) => [item.sku, item]));
    const submitted: {
      index: number;
      warehouseId: string;
      wmsOrderId: string;
    }[] = [];

    for (const group of groups) {
      const subset: OrderRecord = {
        ...order,
        items: group.items.flatMap((groupItem) => {
          const item = itemBySku.get(groupItem.sku);
          if (!item) return [];
          return [
            {
              ...item,
              quantity: groupItem.quantity,
            },
          ];
        }),
      };
      let outcome: SubmitOrderToWmsOutcome;
      try {
        outcome = await deps.wms.submitOrder({
          order: subset,
          warehouseId: group.warehouseId,
        });
      } catch (error) {
        const errorCode = describeFault(error);
        await deps.exceptions.create({
          organizationId,
          orderId,
          type: "wms_failed",
          message: errorCode,
          details: {
            warehouseId: group.warehouseId,
            groupIndex: group.index,
            operation: "submit",
          },
          createdAt: deps.clock.now().toISOString(),
        });
        deps.logger.error("order.submit.failed", {
          organizationId,
          orderId,
          warehouseId: group.warehouseId,
          error: errorCode,
        });
        return { kind: "wms_failed", order, error: errorCode };
      }
      if (outcome.kind === "rejected") {
        return failOrder(
          organizationId,
          orderId,
          "wms_rejected",
          outcome.reason,
          { warehouseId: group.warehouseId, groupIndex: group.index },
          actor,
          order,
        );
      }
      submitted.push({
        index: group.index,
        warehouseId: group.warehouseId,
        wmsOrderId: outcome.wmsOrderId,
      });
    }

    const primary = submitted[0]!;
    const submittedAt = deps.clock.now().toISOString();
    const updated = await deps.orders.transition({
      organizationId,
      orderId,
      from: ["received"],
      to: "submitted",
      at: submittedAt,
      wmsOrderId: primary.wmsOrderId,
    });
    if (!updated) {
      const current = await deps.orders.findById(organizationId, orderId);
      if (current && current.status !== "received") {
        return { kind: "already_submitted", order: current };
      }
      return { kind: "invalid_status", status: "received" };
    }

    await deps.orders.savePlan({
      organizationId,
      orderId,
      plan: {
        groups: groups.map((group) => ({
          ...group,
          wmsOrderId:
            submitted.find((entry) => entry.index === group.index)
              ?.wmsOrderId ?? null,
        })),
      },
    });

    const finalOrder =
      (await deps.orders.findById(organizationId, orderId)) ?? updated;

    await deps.orders.appendEvent({
      organizationId,
      orderId,
      type: "submitted",
      fromStatus: "received",
      toStatus: "submitted",
      message: `${submitted.length} group(s) submitted`,
      actor,
      at: submittedAt,
    });

    deps.logger.info("order.submitted", {
      organizationId,
      orderId,
      groups: submitted.length,
      wmsOrderId: primary.wmsOrderId,
    });

    return { kind: "submitted", order: finalOrder };
  }

  return async function submitOrder(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };

    if (order.status !== "received" || order.wmsOrderId) {
      if (
        order.status === "submitted" ||
        order.status === "accepted" ||
        order.status === "picking" ||
        order.status === "packed" ||
        order.status === "shipped" ||
        order.status === "delivered"
      ) {
        return { kind: "already_submitted", order };
      }
      return { kind: "invalid_status", status: order.status };
    }

    const groups = order.fulfillmentPlan?.groups ?? null;
    if (groups && groups.length > 0) {
      return submitGroups(
        input.organizationId,
        order.id,
        input.actor,
        order,
        groups,
      );
    }

    const warehouseId =
      input.warehouseId ?? order.warehouseId ?? deps.defaultWarehouseId;

    let submission: SubmitOrderToWmsOutcome;
    try {
      submission = await deps.wms.submitOrder({ order, warehouseId });
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.exceptions.create({
        organizationId: input.organizationId,
        orderId: order.id,
        type: "wms_failed",
        message: errorCode,
        details: { warehouseId, operation: "submit" },
        createdAt: deps.clock.now().toISOString(),
      });
      deps.logger.error("order.submit.failed", {
        organizationId: input.organizationId,
        orderId: order.id,
        warehouseId,
        error: errorCode,
      });
      return { kind: "wms_failed", order, error: errorCode };
    }

    if (submission.kind === "rejected") {
      const failedAt = deps.clock.now().toISOString();
      const failed = await deps.orders.transition({
        organizationId: input.organizationId,
        orderId: order.id,
        from: ["received"],
        to: "failed",
        at: failedAt,
      });
      const current = failed ?? order;
      await deps.orders.appendEvent({
        organizationId: input.organizationId,
        orderId: order.id,
        type: "failed",
        fromStatus: "received",
        toStatus: "failed",
        message: submission.reason,
        actor: input.actor,
        at: failedAt,
      });
      await deps.exceptions.create({
        organizationId: input.organizationId,
        orderId: order.id,
        type: "wms_rejected",
        message: submission.reason,
        details: { warehouseId },
        createdAt: failedAt,
      });
      deps.logger.warn("order.submit.rejected", {
        organizationId: input.organizationId,
        orderId: order.id,
        warehouseId,
        reason: submission.reason,
      });
      return { kind: "wms_rejected", order: current, reason: submission.reason };
    }

    const submittedAt = submission.submittedAt;
    const updated = await deps.orders.transition({
      organizationId: input.organizationId,
      orderId: order.id,
      from: ["received"],
      to: "submitted",
      at: submittedAt,
      wmsOrderId: submission.wmsOrderId,
    });
    if (!updated) {
      const current = await deps.orders.findById(
        input.organizationId,
        order.id,
      );
      if (current && current.status !== "received") {
        return { kind: "already_submitted", order: current };
      }
      return { kind: "invalid_status", status: "received" };
    }

    await deps.orders.appendEvent({
      organizationId: input.organizationId,
      orderId: order.id,
      type: "submitted",
      fromStatus: "received",
      toStatus: "submitted",
      message: null,
      actor: input.actor,
      at: submittedAt,
    });

    deps.logger.info("order.submitted", {
      organizationId: input.organizationId,
      orderId: order.id,
      wmsOrderId: submission.wmsOrderId,
      warehouseId,
    });

    return { kind: "submitted", order: updated };
  };
}
