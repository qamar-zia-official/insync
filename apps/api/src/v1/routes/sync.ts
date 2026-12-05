
import { Hono } from "hono";
import { SyncInventoryRequestSchema } from "@repo/contracts";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { pageFromQuery, parseBody, channelScopeFromParams } from "../params";

export function createSyncRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/:organizationId/channels/:channelId/sync", async (c) => {
    const scope = await channelScopeFromParams(c);
    const raw = await c.req.text();
    let body: { trigger?: "manual" | "scheduled" | "install" } = {};
    if (raw.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new AppError("validation_failed", {
          context: { reason: "invalid_json" },
        });
      }
      body = parseBody(SyncInventoryRequestSchema, json);
    }

    const outcome = await c.get("container").useCases.syncInventory({
      scope,
      trigger: body.trigger ?? "manual",
      actor: c.get("operator"),
    });

    if (outcome.kind === "channel_not_found") {
      throw new AppError("not_found", { context: { channelId: scope.externalId } });
    }
    if (outcome.kind === "channel_inactive") {
      throw new AppError("conflict", {
        context: { status: outcome.status },
      });
    }
    return c.json({ data: { run: outcome.run, counts: outcome.counts } });
  });

  app.get("/:organizationId/channels/:channelId/sync-runs", async (c) => {
    const scope = await channelScopeFromParams(c);
    const page = pageFromQuery(c);
    const result = await c
      .get("container")
      .useCases.listSyncRuns({ scope, ...page });
    return c.json({
      data: result.items,
      page: {
        limit: page.limit,
        offset: page.offset,
        nextOffset: result.nextOffset,
      },
    });
  });

  return app;
}
