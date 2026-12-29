import { z } from "zod";
import {
  EXCEPTION_STATUSES,
  EXCEPTION_TYPES,
  ORDER_EVENT_TYPES,
  ORDER_SOURCES,
  ORDER_STATUSES,
  SHIPMENT_STATUSES,
  SHIPPING_PREFERENCES,
  WMS_EVENT_TYPES,
} from "@repo/domain";
import { PageQuerySchema, PageSchema } from "./envelope.schema";

const isoDateTime = z
  .string()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "Use an ISO-8601 timestamp.",
  );

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value ?? null);

const nullableEmail = z
  .string()
  .trim()
  .email()
  .max(320)
  .nullish()
  .transform((value) => value ?? null);

export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export const OrderSourceSchema = z.enum(ORDER_SOURCES);
export const OrderEventTypeSchema = z.enum(ORDER_EVENT_TYPES);
export const ExceptionTypeSchema = z.enum(EXCEPTION_TYPES);
export const ExceptionStatusSchema = z.enum(EXCEPTION_STATUSES);
export const ShipmentStatusSchema = z.enum(SHIPMENT_STATUSES);
export const WmsEventTypeSchema = z.enum(WMS_EVENT_TYPES);
export const ShippingPreferenceSchema = z.enum(SHIPPING_PREFERENCES);

export const ShippingAddressSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  line1: z.string().trim().min(1).max(300),
  line2: nullableText(300),
  city: z.string().trim().min(1).max(200),
  region: nullableText(200),
  postalCode: z.string().trim().min(1).max(40),
  countryCode: z
    .string()
    .trim()
    .length(2)
    .transform((value) => value.toUpperCase()),
  phone: nullableText(40),
  email: nullableEmail,
});
export type ShippingAddress = z.infer<typeof ShippingAddressSchema>;

export const OrderItemInputSchema = z.strictObject({
  sku: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  quantity: z.number().int().positive().max(100_000),
  unitPriceCents: z.number().int().nonnegative(),
});
export type OrderItemInput = z.infer<typeof OrderItemInputSchema>;

export const CreateOrderRequestSchema = z.strictObject({
  externalOrderId: z.string().trim().min(1).max(255),
  customerName: z.string().trim().min(1).max(200),
  customerEmail: nullableEmail,
  shippingAddress: ShippingAddressSchema,
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((value) => value.toUpperCase()),
  totalAmountCents: z.number().int().nonnegative(),
  warehouseId: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .nullish()
    .transform((value) => value ?? null),
  shippingPreference: ShippingPreferenceSchema.nullish().transform(
    (value) => value ?? null,
  ),
  items: z.array(OrderItemInputSchema).min(1).max(500),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;

export const IngestOrdersRequestSchema = z.strictObject({
  organizationId: z.string().uuid(),
  source: OrderSourceSchema.default("api"),
  channelId: z
    .string()
    .uuid()
    .nullish()
    .transform((value) => value ?? null),
  submitToWms: z.boolean().default(true),
  warehouseId: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .nullish()
    .transform((value) => value ?? null),
  shippingPreference: ShippingPreferenceSchema.nullish().transform(
    (value) => value ?? null,
  ),
  orders: z.array(CreateOrderRequestSchema).min(1).max(100),
});
export type IngestOrdersRequest = z.infer<typeof IngestOrdersRequestSchema>;

export const OrderItemSchema = z.object({
  id: z.string(),
  sku: z.string(),
  title: z.string(),
  quantity: z.number().int(),
  unitPriceCents: z.number().int(),
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

export const OrderSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  channelId: z.string().uuid().nullable(),
  source: OrderSourceSchema,
  externalOrderId: z.string(),
  status: OrderStatusSchema,
  customerName: z.string(),
  customerEmail: z.string().nullable(),
  shippingAddress: ShippingAddressSchema,
  currency: z.string(),
  totalAmountCents: z.number().int(),
  warehouseId: z.string().nullable(),
  wmsOrderId: z.string().nullable(),
  shippingPreference: ShippingPreferenceSchema.nullable(),
  fulfillmentPlan: z
    .object({
      groups: z.array(
        z.object({
          index: z.number().int(),
          warehouseId: z.string(),
          items: z.array(
            z.object({ sku: z.string(), quantity: z.number().int() }),
          ),
          wmsOrderId: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
  items: z.array(OrderItemSchema),
  receivedAt: z.string(),
  submittedAt: z.string().nullable(),
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Order = z.infer<typeof OrderSchema>;

export const OrderEventSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  type: OrderEventTypeSchema,
  fromStatus: OrderStatusSchema.nullable(),
  toStatus: OrderStatusSchema,
  message: z.string().nullable(),
  actor: z.string(),
  createdAt: z.string(),
});
export type OrderEvent = z.infer<typeof OrderEventSchema>;

export const ShipmentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  carrier: z.string().nullable(),
  service: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  status: ShipmentStatusSchema,
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Shipment = z.infer<typeof ShipmentSchema>;

export const OrderExceptionSchema = z.object({
  id: z.string(),
  organizationId: z.string().uuid(),
  orderId: z.string().uuid().nullable(),
  type: ExceptionTypeSchema,
  status: ExceptionStatusSchema,
  message: z.string(),
  details: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
  resolutionNote: z.string().nullable(),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderException = z.infer<typeof OrderExceptionSchema>;

export const OrderSubmissionSchema = z.object({
  kind: z.enum(["submitted", "skipped", "failed"]),
  wmsOrderId: z.string().nullable(),
  message: z.string().nullable(),
});
export type OrderSubmission = z.infer<typeof OrderSubmissionSchema>;

export const OrderIngestResultSchema = z.object({
  kind: z.enum(["created", "duplicate"]),
  order: OrderSchema,
  submission: OrderSubmissionSchema.nullable(),
});
export type OrderIngestResult = z.infer<typeof OrderIngestResultSchema>;

export const IngestOrdersResponseSchema = z.object({
  data: z.object({ results: z.array(OrderIngestResultSchema) }),
});
export type IngestOrdersResponse = z.infer<typeof IngestOrdersResponseSchema>;

export const OrderParamsSchema = z.object({
  orderId: z.string().uuid(),
});
export type OrderParams = z.infer<typeof OrderParamsSchema>;

export const OrderListQuerySchema = PageQuerySchema.extend({
  organizationId: z.string().uuid(),
  status: OrderStatusSchema.optional(),
});
export type OrderListQuery = z.infer<typeof OrderListQuerySchema>;

export const GetOrderQuerySchema = z.object({
  organizationId: z.string().uuid(),
});
export type GetOrderQuery = z.infer<typeof GetOrderQuerySchema>;

export const ListOrdersResponseSchema = z.object({
  data: z.array(OrderSchema),
  page: PageSchema,
});
export type ListOrdersResponse = z.infer<typeof ListOrdersResponseSchema>;

export const OrderDetailSchema = z.object({
  order: OrderSchema,
  events: z.array(OrderEventSchema),
  shipment: ShipmentSchema.nullable(),
});
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

export const GetOrderResponseSchema = z.object({
  data: OrderDetailSchema,
});
export type GetOrderResponse = z.infer<typeof GetOrderResponseSchema>;

export const AllocateOrderRequestSchema = z.strictObject({
  organizationId: z.string().uuid(),
});
export type AllocateOrderRequest = z.infer<typeof AllocateOrderRequestSchema>;

export const AllocateOrderResponseSchema = z.object({
  data: z.object({ order: OrderSchema, groups: z.number().int() }),
});
export type AllocateOrderResponse = z.infer<typeof AllocateOrderResponseSchema>;

export const SubmitOrderRequestSchema = z.strictObject({
  organizationId: z.string().uuid(),
  warehouseId: z.string().trim().min(1).max(255).optional(),
});
export type SubmitOrderRequest = z.infer<typeof SubmitOrderRequestSchema>;

export const SubmitOrderResponseSchema = z.object({
  data: z.object({ order: OrderSchema }),
});
export type SubmitOrderResponse = z.infer<typeof SubmitOrderResponseSchema>;

export const CancelOrderRequestSchema = z.strictObject({
  organizationId: z.string().uuid(),
  reason: z.string().trim().max(2_000).optional(),
});
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const CancelOrderResponseSchema = z.object({
  data: z.object({ order: OrderSchema }),
});
export type CancelOrderResponse = z.infer<typeof CancelOrderResponseSchema>;

export const ExceptionParamsSchema = z.object({
  exceptionId: z.string().uuid(),
});
export type ExceptionParams = z.infer<typeof ExceptionParamsSchema>;

export const ExceptionListQuerySchema = PageQuerySchema.extend({
  organizationId: z.string().uuid(),
  status: ExceptionStatusSchema.optional(),
});
export type ExceptionListQuery = z.infer<typeof ExceptionListQuerySchema>;

export const ListExceptionsResponseSchema = z.object({
  data: z.array(OrderExceptionSchema),
  page: PageSchema,
});
export type ListExceptionsResponse = z.infer<
  typeof ListExceptionsResponseSchema
>;

export const ResolveExceptionRequestSchema = z.strictObject({
  organizationId: z.string().uuid(),
  status: z.enum(["resolved", "dismissed"]),
  note: z.string().trim().max(2_000).optional(),
});
export type ResolveExceptionRequest = z.infer<
  typeof ResolveExceptionRequestSchema
>;

export const ResolveExceptionResponseSchema = z.object({
  data: OrderExceptionSchema,
});
export type ResolveExceptionResponse = z.infer<
  typeof ResolveExceptionResponseSchema
>;

const wmsEventBase = {
  eventId: z.string().trim().min(1).max(255),
  organizationId: z.string().uuid(),
  orderId: z.string().uuid(),
  occurredAt: isoDateTime,
  wmsOrderId: z.string().trim().min(1).max(255).nullish(),
};

const shipmentFields = {
  carrier: z.string().trim().max(200).nullish(),
  service: z.string().trim().max(200).nullish(),
  trackingNumber: z.string().trim().max(200).nullish(),
  trackingUrl: z.string().trim().url().max(2_000).nullish(),
};

const reasonField = {
  reason: z.string().trim().max(2_000).nullish(),
};

export const WmsEventPayloadSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...wmsEventBase, type: z.literal("accepted") }),
  z.strictObject({ ...wmsEventBase, type: z.literal("picking") }),
  z.strictObject({ ...wmsEventBase, type: z.literal("packed") }),
  z.strictObject({
    ...wmsEventBase,
    ...shipmentFields,
    type: z.literal("shipped"),
  }),
  z.strictObject({ ...wmsEventBase, type: z.literal("delivered") }),
  z.strictObject({
    ...wmsEventBase,
    ...reasonField,
    type: z.literal("cancelled"),
  }),
  z.strictObject({
    ...wmsEventBase,
    ...reasonField,
    type: z.literal("failed"),
  }),
]);
export type WmsEventPayload = z.infer<typeof WmsEventPayloadSchema>;
