import type { MiddlewareHandler } from "hono";
import { AppError } from "@repo/domain";
import type { AppEnv } from "./types";

function timingSafeEqual(left: string, right: string): boolean {
  let mismatch = left.length === right.length ? 0 : 1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

/**
 * Operator bearer authentication for dashboard/API consumers. Webhooks and
 * OAuth use their own verification and never pass through this middleware.
 */

export const requireOperator: MiddlewareHandler<AppEnv> = async (c, next) => {
  const env = c.get("env");
  const expected = env.OPERATOR_API_TOKEN;

  if (!expected) {
    if (env.NODE_ENV === "production") {
      throw new AppError("unauthenticated");
    }
    c.set("operator", "dev");
    await next();
    return;
  }

  const header = c.req.header("authorization");
  const token =
    header && header.toLowerCase().startsWith("bearer ")
      ? header.slice(7).trim()
      : "";
  if (!token || !timingSafeEqual(token, expected)) {
    throw new AppError("unauthenticated");
  }

  c.set("operator", "operator");
  await next();
};
