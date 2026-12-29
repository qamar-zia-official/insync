import "server-only";

import {
  AllocateOrderResponseSchema,
  CancelOrderResponseSchema,
  GetOrderResponseSchema,
  IngestOrdersResponseSchema,
  ListOrdersResponseSchema,
  SubmitOrderResponseSchema,
  type AllocateOrderRequest,
  type CancelOrderRequest,
  type IngestOrdersRequest,
  type OrderListQuery,
  type SubmitOrderRequest,
} from "@repo/contracts";
import { apiGet, apiPost } from "../../../../lib/api-client";

export function listOrders(query: OrderListQuery) {
  return apiGet("/v1/orders", ListOrdersResponseSchema, {
    organizationId: query.organizationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
    ...(query.offset !== undefined ? { offset: String(query.offset) } : {}),
  });
}

export function getOrder(organizationId: string, orderId: string) {
  return apiGet(
    `/v1/orders/${orderId}`,
    GetOrderResponseSchema,
    { organizationId },
  );
}

export function ingestOrders(input: IngestOrdersRequest) {
  return apiPost("/v1/orders", input, IngestOrdersResponseSchema);
}

export function allocateOrder(
  orderId: string,
  input: AllocateOrderRequest,
) {
  return apiPost(
    `/v1/orders/${orderId}/allocate`,
    input,
    AllocateOrderResponseSchema,
  );
}

export function submitOrder(orderId: string, input: SubmitOrderRequest) {
  return apiPost(
    `/v1/orders/${orderId}/submit`,
    input,
    SubmitOrderResponseSchema,
  );
}

export function cancelOrder(orderId: string, input: CancelOrderRequest) {
  return apiPost(
    `/v1/orders/${orderId}/cancel`,
    input,
    CancelOrderResponseSchema,
  );
}
