import { Hono } from "hono";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { channelScopeFromParams, cursorPageFromQuery } from "../params";

const MAX_PRODUCT_OR_LEVEL_PAGE = 50;

function providerSource(c: Parameters<typeof channelScopeFromParams>[0]) {
  return c.get("container").sources.get("shopify");
}

export function createShopifyProviderRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get(
    "/:organizationId/channels/:channelId/shopify/products",
    async (c) => {
      const scope = await channelScopeFromParams(c);
      if (scope.provider !== "shopify") {
        throw new AppError("unsupported", {
          context: { provider: scope.provider },
        });
      }
      const page = cursorPageFromQuery(c);
      const limit = Math.min(page.limit, MAX_PRODUCT_OR_LEVEL_PAGE);
      const result = await providerSource(c).fetchProductsPage({
        scope,
        limit,
        cursor: page.cursor ?? null,
      });
      return c.json({
        data: result.items,
        page: { limit, nextCursor: result.nextCursor },
      });
    },
  );

  app.get(
    "/:organizationId/channels/:channelId/shopify/locations",
    async (c) => {
      const scope = await channelScopeFromParams(c);
      if (scope.provider !== "shopify") {
        throw new AppError("unsupported", {
          context: { provider: scope.provider },
        });
      }
      const page = cursorPageFromQuery(c);
      const result = await providerSource(c).fetchLocationsPage({
        scope,
        limit: page.limit,
        cursor: page.cursor ?? null,
      });
      return c.json({
        data: result.items,
        page: { limit: page.limit, nextCursor: result.nextCursor },
      });
    },
  );

  app.get("/:organizationId/channels/:channelId/shopify/levels", async (c) => {
    const scope = await channelScopeFromParams(c);
    if (scope.provider !== "shopify") {
      throw new AppError("unsupported", {
        context: { provider: scope.provider },
      });
    }
    const page = cursorPageFromQuery(c);
    const limit = Math.min(page.limit, MAX_PRODUCT_OR_LEVEL_PAGE);
    const result = await providerSource(c).fetchInventoryLevelsPage({
      scope,
      limit,
      cursor: page.cursor ?? null,
    });
    return c.json({
      data: result.items,
      page: { limit, nextCursor: result.nextCursor },
    });
  });

  app.get(
    "/:organizationId/channels/:channelId/shopify/inventory",
    async (c) => {
      const scope = await channelScopeFromParams(c);
      if (scope.provider !== "shopify") {
        throw new AppError("unsupported", {
          context: { provider: scope.provider },
        });
      }
      const snapshot = await providerSource(c).fetchSnapshot({ scope });
      return c.json({ data: snapshot });
    },
  );

  return app;
}
