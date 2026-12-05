import { Hono } from "hono";
import { requireOperator } from "../lib/auth";
import type { AppEnv } from "../lib/types";
import { createInventoryRoutes } from "./routes/inventory";
import { createOrganizationRoutes } from "./routes/organizations";
import { createShopifyProviderRoutes } from "./routes/shopify-provider";
import { createSyncRoutes } from "./routes/sync";
import { createWebhookRoutes } from "./routes/webhooks";

export function createV1Router(): Hono<AppEnv> {
  const root = new Hono<AppEnv>();

  root.route("/webhooks", createWebhookRoutes());

  const secured = new Hono<AppEnv>();
  secured.use("*", requireOperator);
  secured.route("/organizations", createOrganizationRoutes());
  secured.route("/organizations", createInventoryRoutes());
  secured.route("/organizations", createSyncRoutes());
  secured.route("/organizations", createShopifyProviderRoutes());

  root.route("/", secured);
  return root;
}
