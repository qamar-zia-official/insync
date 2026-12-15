import { assertNever } from "./assert-never";
import { AppError } from "./errors/app-error";

export const ORDER_STATUSES = [
  "received",
  "submitted",
  "accepted",
  "picking",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "failed",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_SOURCES = ["api", "shopify", "tiktok"] as const;

export type OrderSource = (typeof ORDER_SOURCES)[number];

export const SHIPPING_PREFERENCES = [
  "cheapest",
  "fastest",
  "balanced",
] as const;

export type ShippingPreference = (typeof SHIPPING_PREFERENCES)[number];

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ["submitted", "cancelled", "failed"],
  submitted: ["accepted", "cancelled", "failed"],
  accepted: ["picking", "cancelled", "failed"],
  picking: ["packed", "cancelled", "failed"],
  packed: ["shipped", "cancelled", "failed"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  failed: [],
};

export function canTransitionOrder(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function assertOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
): void {
  if (!canTransitionOrder(from, to)) {
    throw new AppError("conflict", {
      context: { from, to, reason: "invalid_order_transition" },
    });
  }
}

export function describeOrderStatus(status: OrderStatus): string {
  switch (status) {
    case "received":
      return "The order was received and is waiting to be submitted.";
    case "submitted":
      return "The order was submitted to the warehouse.";
    case "accepted":
      return "The warehouse accepted the order.";
    case "picking":
      return "The warehouse is picking the order.";
    case "packed":
      return "The order is packed and waiting for dispatch.";
    case "shipped":
      return "The order has shipped.";
    case "delivered":
      return "The order was delivered.";
    case "cancelled":
      return "The order was cancelled.";
    case "failed":
      return "The order could not be fulfilled.";
    default:
      return assertNever(status);
  }
}

export interface ShippingAddressRecord {
  readonly name: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly region: string | null;
  readonly postalCode: string;
  readonly countryCode: string;
  readonly phone: string | null;
  readonly email: string | null;
}

export interface OrderItemRecord {
  readonly id: string;
  readonly sku: string;
  readonly title: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

export interface OrderRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly channelId: string | null;
  readonly source: OrderSource;
  readonly externalOrderId: string;
  readonly status: OrderStatus;
  readonly customerName: string;
  readonly customerEmail: string | null;
  readonly shippingAddress: ShippingAddressRecord;
  readonly currency: string;
  readonly totalAmountCents: number;
  readonly warehouseId: string | null;
  readonly wmsOrderId: string | null;
  readonly shippingPreference: ShippingPreference | null;
  readonly fulfillmentPlan: FulfillmentPlanRecord | null;
  readonly items: readonly OrderItemRecord[];
  readonly receivedAt: string;
  readonly submittedAt: string | null;
  readonly shippedAt: string | null;
  readonly deliveredAt: string | null;
  readonly cancelledAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface FulfillmentGroupItem {
  readonly sku: string;
  readonly quantity: number;
}

export interface FulfillmentGroupRecord {
  readonly index: number;
  readonly warehouseId: string;
  readonly items: readonly FulfillmentGroupItem[];
  readonly wmsOrderId: string | null;
}

export interface FulfillmentPlanRecord {
  readonly groups: readonly FulfillmentGroupRecord[];
}

export interface ShippingRateRecord {
  readonly rateId: string;
  readonly carrier: string;
  readonly service: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly estimatedDays: number | null;
}

export const ORDER_EVENT_TYPES = [
  "received",
  "allocated",
  "submitted",
  "accepted",
  "picking",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "failed",
  "exception_opened",
  "exception_resolved",
] as const;

export type OrderEventType = (typeof ORDER_EVENT_TYPES)[number];

export interface OrderEventRecord {
  readonly id: string;
  readonly orderId: string;
  readonly type: OrderEventType;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus;
  readonly message: string | null;
  readonly actor: string;
  readonly createdAt: string;
}

export const SHIPMENT_STATUSES = [
  "label_created",
  "in_transit",
  "delivered",
  "exception",
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export interface ShipmentRecord {
  readonly id: string;
  readonly orderId: string;
  readonly carrier: string | null;
  readonly service: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly status: ShipmentStatus;
  readonly shippedAt: string | null;
  readonly deliveredAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const EXCEPTION_TYPES = [
  "wms_rejected",
  "wms_failed",
  "allocation_failed",
  "carrier_failed",
  "wms_event_invalid",
  "invalid_transition",
  "cancellation_failed",
  "unknown_order",
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_STATUSES = ["open", "resolved", "dismissed"] as const;

export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export interface OrderExceptionRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly orderId: string | null;
  readonly type: ExceptionType;
  readonly status: ExceptionStatus;
  readonly message: string;
  readonly details: Readonly<Record<string, string | number | boolean | null>>;
  readonly resolutionNote: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const WMS_EVENT_TYPES = [
  "accepted",
  "picking",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "failed",
] as const;

export type WmsEventType = (typeof WMS_EVENT_TYPES)[number];

export const WMS_EVENT_ORDER_STATUS: Record<WmsEventType, OrderStatus> = {
  accepted: "accepted",
  picking: "picking",
  packed: "packed",
  shipped: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
  failed: "failed",
};

export function orderStatusForWmsEvent(type: WmsEventType): OrderStatus {
  return WMS_EVENT_ORDER_STATUS[type];
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return status === "delivered" || status === "cancelled" || status === "failed";
}

export function orderStatusForCancellation(
  current: OrderStatus,
): OrderStatus | null {
  if (isTerminalOrderStatus(current)) return null;
  return "cancelled";
}
