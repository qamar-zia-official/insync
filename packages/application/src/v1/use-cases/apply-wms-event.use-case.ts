import type { OrderRecord, WmsEventType } from "@repo/domain";
import {
  canTransitionOrder,
  orderStatusForWmsEvent,
} from "@repo/domain";
import { describeFault } from "../errors";
import type { Clock } from "../ports/clock.port";
import type { Logger } from "../ports/logger.port";
import type { NotificationSender } from "../ports/notification-sender.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type { WmsEventRepository } from "../ports/wms-event.repository.port";
import type {
  SelectShipment,
  SelectShipmentOutcome,
} from "./select-shipment.use-case";

export interface ApplyWmsEventDeps {
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly wmsEvents: WmsEventRepository;
  readonly selectShipment: SelectShipment;
  readonly notifications: NotificationSender;
  readonly notifyEmail: string | null;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ApplyWmsEventInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly eventId: string;
  readonly type: WmsEventType;
  readonly occurredAt: string;
  readonly wmsOrderId: string | null;
  readonly carrier: string | null;
  readonly service: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly reason: string | null;
  readonly traceId: string;
}

export type ApplyWmsEventOutcome =
  | { readonly kind: "applied"; readonly order: OrderRecord }
  | { readonly kind: "duplicate" }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "invalid_transition";
      readonly order: OrderRecord;
      readonly from: string;
      readonly to: string;
    };

export type ApplyWmsEvent = (
  input: ApplyWmsEventInput,
) => Promise<ApplyWmsEventOutcome>;

export function createApplyWmsEvent(
  deps: ApplyWmsEventDeps,
): ApplyWmsEvent {
  return async function applyWmsEvent(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };

    const claim = await deps.wmsEvents.claim({
      organizationId: input.organizationId,
      orderId: order.id,
      eventId: input.eventId,
      eventType: input.type,
      receivedAt: deps.clock.now().toISOString(),
    });
    if (claim.kind === "duplicate") {
      deps.logger.info("order.wms.event.duplicate", {
        organizationId: input.organizationId,
        orderId: order.id,
        eventId: input.eventId,
        traceId: input.traceId,
      });
      return { kind: "duplicate" };
    }

    const nextStatus = orderStatusForWmsEvent(input.type);
    if (!canTransitionOrder(order.status, nextStatus)) {
      await deps.wmsEvents.markFailed(
        input.organizationId,
        claim.id,
        "invalid_transition",
        deps.clock.now().toISOString(),
      );
      await deps.exceptions.create({
        organizationId: input.organizationId,
        orderId: order.id,
        type: "invalid_transition",
        message: `Cannot apply ${input.type} to ${order.status}.`,
        details: {
          eventId: input.eventId,
          from: order.status,
          to: nextStatus,
        },
        createdAt: deps.clock.now().toISOString(),
      });
      deps.logger.warn("order.wms.event.invalid_transition", {
        organizationId: input.organizationId,
        orderId: order.id,
        eventId: input.eventId,
        from: order.status,
        to: nextStatus,
        traceId: input.traceId,
      });
      return {
        kind: "invalid_transition",
        order,
        from: order.status,
        to: nextStatus,
      };
    }

    try {
      const updated = await deps.orders.transition({
        organizationId: input.organizationId,
        orderId: order.id,
        from: [order.status],
        to: nextStatus,
        at: input.occurredAt,
        ...(input.wmsOrderId ? { wmsOrderId: input.wmsOrderId } : {}),
      });
      if (!updated) {
        throw new Error("order transition lost a concurrent update");
      }

      await deps.orders.appendEvent({
        organizationId: input.organizationId,
        orderId: order.id,
        type: input.type,
        fromStatus: order.status,
        toStatus: nextStatus,
        message: input.reason,
        actor: "wms",
        at: input.occurredAt,
      });

      if (input.type === "shipped") {
        await deps.orders.upsertShipment({
          organizationId: input.organizationId,
          orderId: order.id,
          carrier: input.carrier,
          service: input.service,
          trackingNumber: input.trackingNumber,
          trackingUrl: input.trackingUrl,
          status: "in_transit",
          shippedAt: input.occurredAt,
          deliveredAt: null,
          at: input.occurredAt,
        });
      }

      if (input.type === "delivered") {
        await deps.orders.upsertShipment({
          organizationId: input.organizationId,
          orderId: order.id,
          carrier: input.carrier,
          service: input.service,
          trackingNumber: input.trackingNumber,
          trackingUrl: input.trackingUrl,
          status: "delivered",
          shippedAt: null,
          deliveredAt: input.occurredAt,
          at: input.occurredAt,
        });
      }

      if (input.type === "packed") {
        const selection: SelectShipmentOutcome = await deps.selectShipment({
          organizationId: input.organizationId,
          orderId: order.id,
          preference: updated.shippingPreference ?? "balanced",
        });
        if (
          selection.kind !== "shipment_created" &&
          selection.kind !== "skipped"
        ) {
          deps.logger.warn("order.shipping.selection_unsuccessful", {
            organizationId: input.organizationId,
            orderId: order.id,
            outcome: selection.kind,
          });
        }
      }

      if (
        (input.type === "shipped" || input.type === "delivered") &&
        deps.notifyEmail
      ) {
        try {
          await deps.notifications.send({
            subject:
              input.type === "shipped"
                ? `Order ${updated.externalOrderId} has shipped`
                : `Order ${updated.externalOrderId} was delivered`,
            body:
              input.type === "shipped"
                ? `Tracking: ${input.trackingNumber ?? "pending"}.`
                : `Tracking: ${input.trackingNumber ?? "pending"}.`,
          });
        } catch (error) {
          deps.logger.warn("order.notify.failed", {
            organizationId: input.organizationId,
            orderId: order.id,
            error: error instanceof Error ? error.message : "unknown",
          });
        }
      }

      await deps.wmsEvents.markProcessed(
        input.organizationId,
        claim.id,
        deps.clock.now().toISOString(),
      );

      deps.logger.info("order.wms.event.applied", {
        organizationId: input.organizationId,
        orderId: order.id,
        eventId: input.eventId,
        type: input.type,
        from: order.status,
        to: nextStatus,
        traceId: input.traceId,
      });

      return { kind: "applied", order: updated };
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.wmsEvents.markFailed(
        input.organizationId,
        claim.id,
        errorCode,
        deps.clock.now().toISOString(),
      );
      deps.logger.error("order.wms.event.failed", {
        organizationId: input.organizationId,
        orderId: order.id,
        eventId: input.eventId,
        type: input.type,
        error: errorCode,
        traceId: input.traceId,
      });
      throw error;
    }
  };
}
