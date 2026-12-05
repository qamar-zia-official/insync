import { Hono } from "hono";
import {
  AdjustInventoryLevelRequestSchema,
  ChannelLevelParamsSchema,
} from "@repo/contracts";
import type { ProductRecord } from "@repo/domain";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { pageFromQuery, parseBody, channelScopeFromParams } from "../params";

function toProductDto(product: ProductRecord) {
  return {
    id: product.id,
    externalId: product.externalId,
    title: product.title,
    status: product.status,
    updatedAt: product.updatedAt,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      externalId: variant.externalId,
      title: variant.title,
      sku: variant.sku,
      inventoryItemExternalId: variant.inventoryItemExternalId,
      tracked: variant.tracked,
    })),
  };
}

export function createInventoryRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/:organizationId/channels/:channelId/products", async (c) => {
    const scope = await channelScopeFromParams(c);
    const page = pageFromQuery(c);
    const result = await c
      .get("container")
      .useCases.listProducts({ scope, ...page });
    return c.json({
      data: result.items.map(toProductDto),
      page: {
        limit: page.limit,
        offset: page.offset,
        nextOffset: result.nextOffset,
      },
    });
  });

  app.get("/:organizationId/channels/:channelId/locations", async (c) => {
    const scope = await channelScopeFromParams(c);
    const locations = await c
      .get("container")
      .useCases.listLocations(scope);
    return c.json({ data: locations });
  });

  app.get("/:organizationId/channels/:channelId/levels", async (c) => {
    const scope = await channelScopeFromParams(c);
    const page = pageFromQuery(c);
    const locationExternalId = c.req.query("location");
    if (locationExternalId !== undefined && locationExternalId.length > 255) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_location" },
      });
    }
    const result = await c
      .get("container")
      .useCases.listLevels({
        scope,
        ...page,
        ...(locationExternalId ? { locationExternalId } : {}),
      });
    return c.json({
      data: result.items,
      page: {
        limit: page.limit,
        offset: page.offset,
        nextOffset: result.nextOffset,
      },
    });
  });

  app.get("/:organizationId/channels/:channelId/inventory/summary", async (c) => {
    const scope = await channelScopeFromParams(c);
    const container = c.get("container");
    const summary = await container.useCases.inventorySummary({
      scope,
      lowStockThreshold: container.env.LOW_STOCK_THRESHOLD,
    });
    return c.json({ data: summary });
  });

  app.patch("/:organizationId/channels/:channelId/levels/:levelId", async (c) => {
    const scope = await channelScopeFromParams(c);
    const params = ChannelLevelParamsSchema.safeParse(c.req.param());
    if (!params.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_level_id" },
      });
    }
    const levelId = params.data.levelId;
    const body = parseBody(
      AdjustInventoryLevelRequestSchema,
      await c.req.json(),
    );
    const container = c.get("container");
    const outcome = await container.useCases.adjustInventoryLevel({
      scope,
      levelId,
      available: body.available,
      reason: body.reason,
      source: body.source ?? "manual",
      note: body.note ?? null,
      applyToProvider: body.applyToProvider ?? false,
      actor: c.get("operator"),
    });

    if (outcome.kind === "not_found") {
      throw new AppError("not_found", { context: { levelId } });
    }
    if (outcome.kind === "channel_inactive") {
      throw new AppError("conflict", {
        context: { status: outcome.status },
      });
    }
    return c.json({ data: outcome.level });
  });

  return app;
}
