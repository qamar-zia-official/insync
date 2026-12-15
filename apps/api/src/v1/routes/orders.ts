import { Hono } from "hono";
import {
  AllocateOrderRequestSchema,
  CancelOrderRequestSchema,
  ExceptionListQuerySchema,
  ExceptionParamsSchema,
  GetOrderQuerySchema,
  IngestOrdersRequestSchema,
  OrderParamsSchema,
  OrderListQuerySchema,
  ResolveExceptionRequestSchema,
  SubmitOrderRequestSchema,
} from "@repo/contracts";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { parseBody } from "../params";

export function createOrderRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/", async (c) => {
    const body = parseBody(IngestOrdersRequestSchema, await c.req.json());
    const outcome = await c.get("container").useCases.ingestOrders({
      organizationId: body.organizationId,
      source: body.source,
      channelId: body.channelId,
      submitToWms: body.submitToWms,
      warehouseId: body.warehouseId,
      shippingPreference: body.shippingPreference,
      orders: body.orders,
      actor: "operator",
    });
    if (outcome.kind === "organization_not_found") {
      throw new AppError("not_found", {
        context: { organizationId: body.organizationId },
      });
    }
    return c.json({ data: { results: outcome.results } }, 201);
  });

  app.get("/", async (c) => {
    const parsed = OrderListQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_order_query" },
      });
    }
    const outcome = await c.get("container").useCases.listOrders({
      organizationId: parsed.data.organizationId,
      status: parsed.data.status,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
    });
    return c.json({
      data: outcome.items,
      page: {
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        nextOffset: outcome.nextOffset,
      },
    });
  });

  app.get("/:orderId", async (c) => {
    const params = OrderParamsSchema.safeParse(c.req.param());
    const query = GetOrderQuerySchema.safeParse(c.req.query());
    if (!params.success || !query.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_order_params" },
      });
    }
    const outcome = await c.get("container").useCases.getOrder({
      organizationId: query.data.organizationId,
      orderId: params.data.orderId,
    });
    if (outcome.kind === "not_found") {
      throw new AppError("not_found", {
        context: { orderId: params.data.orderId },
      });
    }
    return c.json({
      data: {
        order: outcome.order,
        events: outcome.events,
        shipment: outcome.shipment,
      },
    });
  });

  app.post("/:orderId/allocate", async (c) => {
    const params = OrderParamsSchema.safeParse(c.req.param());
    if (!params.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_order_id" },
      });
    }
    const body = parseBody(AllocateOrderRequestSchema, await c.req.json());
    const outcome = await c.get("container").useCases.allocateOrder({
      organizationId: body.organizationId,
      orderId: params.data.orderId,
      actor: "operator",
    });

    switch (outcome.kind) {
      case "allocated":
        return c.json({
          data: { order: outcome.order, groups: outcome.groups },
        });
      case "not_found":
        throw new AppError("not_found", {
          context: { orderId: params.data.orderId },
        });
      case "invalid_status":
        throw new AppError("conflict", {
          context: { reason: "invalid_status", status: outcome.status },
        });
      case "allocation_failed":
        throw new AppError("conflict", {
          context: { reason: "allocation_failed", detail: outcome.reason },
        });
    }
  });

  app.post("/:orderId/submit", async (c) => {
    const params = OrderParamsSchema.safeParse(c.req.param());
    if (!params.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_order_id" },
      });
    }
    const body = parseBody(SubmitOrderRequestSchema, await c.req.json());
    const outcome = await c.get("container").useCases.submitOrder({
      organizationId: body.organizationId,
      orderId: params.data.orderId,
      warehouseId: body.warehouseId,
      actor: "operator",
    });

    switch (outcome.kind) {
      case "submitted":
      case "already_submitted":
        return c.json({ data: { order: outcome.order } });
      case "not_found":
        throw new AppError("not_found", {
          context: { orderId: params.data.orderId },
        });
      case "invalid_status":
        throw new AppError("conflict", {
          context: { reason: "invalid_status", status: outcome.status },
        });
      case "wms_rejected":
        throw new AppError("conflict", {
          context: { reason: "wms_rejected", detail: outcome.reason },
        });
      case "wms_failed":
        throw new AppError("dependency_failed", {
          context: { reason: "wms_failed", error: outcome.error },
        });
    }
  });

  app.post("/:orderId/cancel", async (c) => {
    const params = OrderParamsSchema.safeParse(c.req.param());
    if (!params.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_order_id" },
      });
    }
    const body = parseBody(CancelOrderRequestSchema, await c.req.json());
    const outcome = await c.get("container").useCases.cancelOrder({
      organizationId: body.organizationId,
      orderId: params.data.orderId,
      reason: body.reason ?? null,
      actor: "operator",
    });

    switch (outcome.kind) {
      case "cancelled":
      case "already_cancelled":
        return c.json({ data: { order: outcome.order } });
      case "not_found":
        throw new AppError("not_found", {
          context: { orderId: params.data.orderId },
        });
      case "invalid_status":
        throw new AppError("conflict", {
          context: { reason: "invalid_status", status: outcome.status },
        });
      case "wms_rejected":
        throw new AppError("conflict", {
          context: { reason: "wms_rejected", detail: outcome.reason },
        });
      case "wms_failed":
        throw new AppError("dependency_failed", {
          context: { reason: "wms_failed", error: outcome.error },
        });
    }
  });

  return app;
}

export function createExceptionRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const parsed = ExceptionListQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_exception_query" },
      });
    }
    const outcome = await c.get("container").useCases.listExceptions({
      organizationId: parsed.data.organizationId,
      status: parsed.data.status,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
    });
    return c.json({
      data: outcome.items,
      page: {
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        nextOffset: outcome.nextOffset,
      },
    });
  });

  app.post("/:exceptionId/resolve", async (c) => {
    const params = ExceptionParamsSchema.safeParse(c.req.param());
    if (!params.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_exception_id" },
      });
    }
    const body = parseBody(ResolveExceptionRequestSchema, await c.req.json());
    const outcome = await c.get("container").useCases.resolveException({
      organizationId: body.organizationId,
      exceptionId: params.data.exceptionId,
      status: body.status,
      note: body.note ?? null,
      actor: "operator",
    });
    if (outcome.kind === "not_found") {
      throw new AppError("not_found", {
        context: { exceptionId: params.data.exceptionId },
      });
    }
    return c.json({ data: outcome.exception });
  });

  return app;
}
