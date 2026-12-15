import type {
  OrderRecord,
  ShipmentRecord,
  ShippingPreference,
  ShippingRateRecord,
} from "@repo/domain";
import { AppError } from "@repo/domain";
import { describeFault } from "../errors";
import type { Clock } from "../ports/clock.port";
import type { Logger } from "../ports/logger.port";
import type { NotificationSender } from "../ports/notification-sender.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type { ShippingProvider } from "../ports/shipping.port";
import type { WarehouseRepository } from "../ports/warehouse.repository.port";

export interface SelectShipmentDeps {
  readonly orders: OrderRepository;
  readonly warehouses: WarehouseRepository;
  readonly shipping: ShippingProvider | null;
  readonly notifications: NotificationSender;
  readonly notifyEmail: string | null;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly preferenceWeightPerDayCents: number;
}

export interface SelectShipmentInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly preference: ShippingPreference;
}

export type SelectShipmentOutcome =
  | {
      readonly kind: "shipment_created";
      readonly order: OrderRecord;
      readonly shipment: ShipmentRecord;
      readonly rate: ShippingRateRecord;
    }
  | { readonly kind: "skipped"; readonly reason: string }
  | { readonly kind: "not_found" }
  | { readonly kind: "shipping_unavailable" }
  | { readonly kind: "carrier_failed"; readonly error: string };

export type SelectShipment = (
  input: SelectShipmentInput,
) => Promise<SelectShipmentOutcome>;

function selectRate(
  rates: readonly ShippingRateRecord[],
  preference: ShippingPreference,
  weightPerDayCents: number,
): ShippingRateRecord {
  const candidates = [...rates];
  if (preference === "cheapest") {
    candidates.sort((left, right) => {
      if (left.amountCents !== right.amountCents) {
        return left.amountCents - right.amountCents;
      }
      return (left.estimatedDays ?? Number.MAX_SAFE_INTEGER) -
        (right.estimatedDays ?? Number.MAX_SAFE_INTEGER);
    });
  } else if (preference === "fastest") {
    candidates.sort((left, right) => {
      const leftDays = left.estimatedDays ?? Number.MAX_SAFE_INTEGER;
      const rightDays = right.estimatedDays ?? Number.MAX_SAFE_INTEGER;
      if (leftDays !== rightDays) return leftDays - rightDays;
      return left.amountCents - right.amountCents;
    });
  } else {
    candidates.sort((left, right) => {
      const leftScore =
        left.amountCents + (left.estimatedDays ?? 0) * weightPerDayCents;
      const rightScore =
        right.amountCents + (right.estimatedDays ?? 0) * weightPerDayCents;
      return leftScore - rightScore;
    });
  }
  return candidates[0]!;
}

export function createSelectShipment(deps: SelectShipmentDeps): SelectShipment {
  return async function selectShipment(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };

    const shipment = await deps.orders.findShipment(
      input.organizationId,
      order.id,
    );
    if (shipment?.trackingNumber) {
      return { kind: "skipped", reason: "already_purchased" };
    }
    if (order.status !== "packed" && order.status !== "picking") {
      return { kind: "skipped", reason: `status:${order.status}` };
    }

    const plan = order.fulfillmentPlan;
    const warehouseId = plan?.groups[0]?.warehouseId ?? order.warehouseId;
    if (!warehouseId) {
      return { kind: "skipped", reason: "no_warehouse" };
    }

    if (!deps.shipping) {
      deps.logger.warn("order.shipping.unavailable", {
        organizationId: input.organizationId,
        orderId: order.id,
      });
      return { kind: "shipping_unavailable" };
    }

    const warehouse = await deps.warehouses.findById(
      input.organizationId,
      warehouseId,
    );
    if (!warehouse) {
      return { kind: "skipped", reason: "warehouse_not_found" };
    }

    let rates: readonly ShippingRateRecord[];
    try {
      rates = await deps.shipping.quote({
        origin: warehouse.address,
        destination: order.shippingAddress,
      });
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.orders.appendEvent({
        organizationId: input.organizationId,
        orderId: order.id,
        type: order.status,
        fromStatus: order.status,
        toStatus: order.status,
        message: `Shipping quote failed: ${errorCode}`,
        actor: "shipping",
        at: deps.clock.now().toISOString(),
      });
      deps.logger.error("order.shipping.quote_failed", {
        organizationId: input.organizationId,
        orderId: order.id,
        error: errorCode,
      });
      return { kind: "carrier_failed", error: errorCode };
    }
    if (rates.length === 0) {
      return { kind: "carrier_failed", error: "no_rates" };
    }

    const rate = selectRate(
      rates,
      input.preference,
      deps.preferenceWeightPerDayCents,
    );

    try {
      const label = await deps.shipping.purchaseLabel({
        rateId: rate.rateId,
        carrier: rate.carrier,
        service: rate.service,
      });
      const shipmentRecord = await deps.orders.upsertShipment({
        organizationId: input.organizationId,
        orderId: order.id,
        carrier: rate.carrier,
        service: rate.service,
        trackingNumber: label.trackingNumber,
        trackingUrl: label.trackingUrl,
        status: "label_created",
        shippedAt: null,
        deliveredAt: null,
        at: deps.clock.now().toISOString(),
      });

      deps.logger.info("order.shipping.label_created", {
        organizationId: input.organizationId,
        orderId: order.id,
        carrier: rate.carrier,
        service: rate.service,
        trackingNumber: label.trackingNumber,
      });

      if (deps.notifyEmail) {
        try {
          await deps.notifications.send({
            subject: `Order ${order.externalOrderId} is ready to ship`,
            body: [
              `Carrier: ${rate.carrier} ${rate.service}`,
              `Tracking: ${label.trackingNumber}`,
              label.trackingUrl ? `Label: ${label.trackingUrl}` : null,
            ]
              .filter((line): line is string => line !== null)
              .join("\n"),
          });
        } catch (error) {
          deps.logger.warn("order.notify.failed", {
            organizationId: input.organizationId,
            orderId: order.id,
            error: error instanceof AppError ? error.code : "unknown",
          });
        }
      }

      return {
        kind: "shipment_created",
        order,
        shipment: shipmentRecord,
        rate,
      };
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.orders.appendEvent({
        organizationId: input.organizationId,
        orderId: order.id,
        type: order.status,
        fromStatus: order.status,
        toStatus: order.status,
        message: `Label purchase failed: ${errorCode}`,
        actor: "shipping",
        at: deps.clock.now().toISOString(),
      });
      deps.logger.error("order.shipping.purchase_failed", {
        organizationId: input.organizationId,
        orderId: order.id,
        error: errorCode,
      });
      return { kind: "carrier_failed", error: errorCode };
    }
  };
}
