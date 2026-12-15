import type {
  FulfillmentPlanRecord,
  OrderEventRecord,
  OrderEventType,
  OrderRecord,
  OrderSource,
  OrderStatus,
  ShipmentRecord,
  ShipmentStatus,
  ShippingAddressRecord,
  ShippingPreference,
} from "@repo/domain";

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextOffset: number | null;
}

export interface PageInput {
  readonly limit: number;
  readonly offset: number;
}

export interface CreateOrderItemInput {
  readonly sku: string;
  readonly title: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

export interface CreateOrderInput {
  readonly organizationId: string;
  readonly channelId: string | null;
  readonly source: OrderSource;
  readonly externalOrderId: string;
  readonly customerName: string;
  readonly customerEmail: string | null;
  readonly shippingAddress: ShippingAddressRecord;
  readonly currency: string;
  readonly totalAmountCents: number;
  readonly warehouseId: string | null;
  readonly shippingPreference: ShippingPreference | null;
  readonly items: readonly CreateOrderItemInput[];
  readonly receivedAt: string;
}

export type CreateOrderResult =
  | { readonly kind: "created"; readonly order: OrderRecord }
  | { readonly kind: "existing"; readonly order: OrderRecord };

export interface ListOrdersQuery extends PageInput {
  readonly status?: OrderStatus;
}

export interface TransitionOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly from: readonly OrderStatus[];
  readonly to: OrderStatus;
  readonly at: string;
  readonly wmsOrderId?: string | null;
}

export interface AppendOrderEventInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly type: OrderEventType;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus;
  readonly message: string | null;
  readonly actor: string;
  readonly at: string;
}

export interface UpsertShipmentInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly carrier: string | null;
  readonly service: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly status: ShipmentStatus;
  readonly shippedAt: string | null;
  readonly deliveredAt: string | null;
  readonly at: string;
}

export interface SaveOrderPlanInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly plan: FulfillmentPlanRecord;
}

export interface TrackedShipment {
  readonly organizationId: string;
  readonly orderId: string;
  readonly shipment: ShipmentRecord;
}

export interface OrderRepository {
  createIfAbsent(input: CreateOrderInput): Promise<CreateOrderResult>;
  findById(
    organizationId: string,
    orderId: string,
  ): Promise<OrderRecord | null>;
  findByExternalId(
    organizationId: string,
    source: OrderSource,
    externalOrderId: string,
  ): Promise<OrderRecord | null>;
  list(
    organizationId: string,
    query: ListOrdersQuery,
  ): Promise<Page<OrderRecord>>;
  transition(input: TransitionOrderInput): Promise<OrderRecord | null>;
  appendEvent(input: AppendOrderEventInput): Promise<OrderEventRecord>;
  listEvents(
    organizationId: string,
    orderId: string,
  ): Promise<readonly OrderEventRecord[]>;
  upsertShipment(input: UpsertShipmentInput): Promise<ShipmentRecord>;
  findShipment(
    organizationId: string,
    orderId: string,
  ): Promise<ShipmentRecord | null>;
  savePlan(input: SaveOrderPlanInput): Promise<OrderRecord | null>;
  findShipmentByTracking(
    trackingNumber: string,
  ): Promise<TrackedShipment | null>;
}
