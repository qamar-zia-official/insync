import type { OrderRecord, ShipmentRecord } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { Logger } from "../ports/logger.port";
import type { NotificationSender } from "../ports/notification-sender.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type { ShippingProvider } from "../ports/shipping.port";

export interface ApplyTrackingUpdateDeps {
  readonly orders: OrderRepository;
  readonly shipping: ShippingProvider | null;
  readonly notifications: NotificationSender;
  readonly notifyEmail: string | null;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ApplyTrackingUpdateInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly trackingNumber: string;
}

export type ApplyTrackingUpdateOutcome =
  | {
      readonly kind: "updated";
      readonly order: OrderRecord;
      readonly shipment: ShipmentRecord;
      readonly status: "in_transit" | "delivered" | "exception";
    }
  | { readonly kind: "unchanged"; readonly reason: string }
  | { readonly kind: "not_found" }
  | { readonly kind: "shipping_unavailable" };

export type ApplyTrackingUpdate = (
  input: ApplyTrackingUpdateInput,
) => Promise<ApplyTrackingUpdateOutcome>;

export function createApplyTrackingUpdate(
  deps: ApplyTrackingUpdateDeps,
): ApplyTrackingUpdate {
  return async function applyTrackingUpdate(input) {
    const tracked = await deps.orders.findShipmentByTracking(
      input.trackingNumber,
    );
    if (!tracked || tracked.organizationId !== input.organizationId) {
      return { kind: "not_found" };
    }
    const { shipment } = tracked;

    if (!deps.shipping) {
      return { kind: "shipping_unavailable" };
    }
    if (!shipment.carrier) {
      return { kind: "unchanged", reason: "no_carrier" };
    }
    if (shipment.status === "delivered") {
      return { kind: "unchanged", reason: "already_delivered" };
    }

    const order = await deps.orders.findById(
      tracked.organizationId,
      tracked.orderId,
    );
    if (!order) return { kind: "not_found" };

    const status = await deps.shipping.fetchTracking({
      carrier: shipment.carrier,
      trackingNumber: input.trackingNumber,
    });
    const at = deps.clock.now().toISOString();

    if (status === "delivered") {
      if (order.status !== "shipped") {
        return { kind: "unchanged", reason: `order_status:${order.status}` };
      }
      const delivered = await deps.orders.transition({
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        from: ["shipped"],
        to: "delivered",
        at,
      });
      if (!delivered) {
        return { kind: "unchanged", reason: "transition_lost" };
      }
      await deps.orders.appendEvent({
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        type: "delivered",
        fromStatus: "shipped",
        toStatus: "delivered",
        message: null,
        actor: "carrier",
        at,
      });
      const updatedShipment = await deps.orders.upsertShipment({
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        carrier: null,
        service: null,
        trackingNumber: null,
        trackingUrl: null,
        status: "delivered",
        shippedAt: null,
        deliveredAt: at,
        at,
      });

      if (deps.notifyEmail) {
        try {
          await deps.notifications.send({
            subject: `Order ${order.externalOrderId} was delivered`,
            body: `Tracking ${input.trackingNumber} shows delivered.`,
          });
        } catch (error) {
          deps.logger.warn("order.notify.failed", {
            organizationId: tracked.organizationId,
            orderId: tracked.orderId,
            error: error instanceof Error ? error.message : "unknown",
          });
        }
      }

      deps.logger.info("order.delivered", {
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        trackingNumber: input.trackingNumber,
      });
      return {
        kind: "updated",
        order: delivered,
        shipment: updatedShipment,
        status,
      };
    }

    if (
      (status === "in_transit" && shipment.status !== "in_transit") ||
      (status === "exception" && shipment.status !== "exception")
    ) {
      const updatedShipment = await deps.orders.upsertShipment({
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        carrier: null,
        service: null,
        trackingNumber: null,
        trackingUrl: null,
        status,
        shippedAt: null,
        deliveredAt: null,
        at,
      });
      if (status === "exception") {
        deps.logger.warn("order.tracking.exception", {
          organizationId: tracked.organizationId,
          orderId: tracked.orderId,
          trackingNumber: input.trackingNumber,
        });
      } else {
        deps.logger.info("order.tracking.in_transit", {
          organizationId: tracked.organizationId,
          orderId: tracked.orderId,
          trackingNumber: input.trackingNumber,
        });
      }
      return {
        kind: "updated",
        order,
        shipment: updatedShipment,
        status,
      };
    }

    return { kind: "unchanged", reason: "no_status_change" };
  };
}
