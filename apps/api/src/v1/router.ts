import { Hono } from "hono";
import { requireOperator } from "../lib/auth";
import type { AppEnv } from "../lib/types";
import { createExceptionRoutes, createOrderRoutes } from "./routes/orders";
import { createOrganizationRoutes } from "./routes/organizations";
import { createWarehouseRoutes } from "./routes/warehouses";
import { createWebhookRoutes } from "./routes/webhooks";

export function createV1Router(): Hono<AppEnv> {
  const root = new Hono<AppEnv>();

  root.route("/webhooks", createWebhookRoutes());

  const secured = new Hono<AppEnv>();

  secured.use("*", requireOperator);
  secured.route("/organizations", createOrganizationRoutes());
  secured.route("/organizations", createWarehouseRoutes());
  secured.route("/orders", createOrderRoutes());
  secured.route("/exceptions", createExceptionRoutes());

  root.route("/", secured);
  return root;
}
