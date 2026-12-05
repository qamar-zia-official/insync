
import type { Context } from "hono";
import {
  ChannelParamsSchema,
  CursorPageQuerySchema,
  PageQuerySchema,
} from "@repo/contracts";
import { AppError, type ChannelScope } from "@repo/domain";
import type { AppEnv } from "../lib/types";

export async function channelScopeFromParams(
  c: Context<AppEnv>,
): Promise<ChannelScope> {
  const parsed = ChannelParamsSchema.safeParse(c.req.param());
  if (!parsed.success) {
    throw new AppError("validation_failed", {
      context: { reason: "invalid_scope" },
    });
  }

  const outcome = await c.get("container").useCases.getChannel({
    organizationId: parsed.data.organizationId,
    channelId: parsed.data.channelId,
  });
  if (outcome.kind === "not_found") {
    throw new AppError("not_found", {
      context: { channelId: parsed.data.channelId },
    });
  }

  return {
    organizationId: outcome.channel.organizationId,
    provider: outcome.channel.provider,
    externalId: outcome.channel.externalId,
  };
}

export function pageFromQuery(c: Context<AppEnv>) {
  const parsed = PageQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new AppError("validation_failed", {
      context: { reason: "invalid_page" },
    });
  }
  return parsed.data;
}

export function cursorPageFromQuery(c: Context<AppEnv>) {
  const parsed = CursorPageQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new AppError("validation_failed", {
      context: { reason: "invalid_cursor_page" },
    });
  }
  return parsed.data;
}

export function parseBody<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) => { success: true; data: T } | { success: false };
  },
  value: unknown,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError("validation_failed");
  }
  return parsed.data;
}
