import { Hono } from "hono";
import {
  ChannelParamsSchema,
  CreateOrganizationRequestSchema,
  OrganizationParamsSchema,
} from "@repo/contracts";
import { AppError } from "@repo/domain";
import type { AppEnv } from "../../lib/types";
import { parseBody } from "../params";

export function createOrganizationRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const organizations = await c.get("container").useCases.listOrganizations();
    return c.json({ data: organizations });
  });

  app.post("/", async (c) => {
    const body = parseBody(CreateOrganizationRequestSchema, await c.req.json());

    const outcome = await c.get("container").useCases.createOrganization(body);
    if (outcome.kind === "slug_taken") {
      throw new AppError("conflict", {
        context: { reason: "organization_slug_taken" },
      });
    }
    return c.json({ data: outcome.organization }, 201);
  });

  app.get("/:organizationId", async (c) => {
    const parsed = OrganizationParamsSchema.safeParse(c.req.param());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_organization_id" },
      });
    }
    const outcome = await c
      .get("container")
      .useCases.getOrganization(parsed.data.organizationId);
    if (outcome.kind === "not_found") {
      throw new AppError("not_found", {
        context: { organizationId: parsed.data.organizationId },
      });
    }
    return c.json({ data: outcome.organization });
  });

  app.get("/:organizationId/channels", async (c) => {
    const parsed = OrganizationParamsSchema.safeParse(c.req.param());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_organization_id" },
      });
    }

    const channels = await c
      .get("container")
      .useCases.listChannels(parsed.data.organizationId);
    return c.json({ data: channels });
  });

  app.get("/:organizationId/channels/:channelId", async (c) => {
    const parsed = ChannelParamsSchema.safeParse(c.req.param());
    if (!parsed.success) {
      throw new AppError("validation_failed", {
        context: { reason: "invalid_channel_params" },
      });
    }
    const outcome = await c.get("container").useCases.getChannel(parsed.data);
    if (outcome.kind === "not_found") {
      throw new AppError("not_found", {
        context: { channelId: parsed.data.channelId },
      });
    }
    return c.json({ data: outcome.channel });
  });

  return app;
}
