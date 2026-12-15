import { Hono } from "hono";
import {
  CreateWarehouseRequestSchema,
  OrganizationParamsSchema,
} from "@repo/contracts";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { parseBody } from "../params";

export function createWarehouseRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/:organizationId/warehouses", async (c) => {
    const parsed = OrganizationParamsSchema.safeParse(c.req.param());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_organization_id" },
      });
    }
    const body = parseBody(CreateWarehouseRequestSchema, await c.req.json());
    const warehouse = await c
      .get("container")
      .warehouses.create({
        organizationId: parsed.data.organizationId,
        name: body.name,
        address: body.address,
      });
    return c.json({ data: warehouse }, 201);
  });

  app.get("/:organizationId/warehouses", async (c) => {
    const parsed = OrganizationParamsSchema.safeParse(c.req.param());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_organization_id" },
      });
    }
    const warehouses = await c
      .get("container")
      .warehouses.list(parsed.data.organizationId);
    return c.json({ data: warehouses });
  });

  return app;
}
