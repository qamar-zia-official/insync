import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError, isAppError } from "@repo/domain";
import type { AppErrorCode } from "@repo/domain";
import type { ErrorBody } from "@repo/contracts";
import type { AppEnv } from "./types";

const STATUS_BY_CODE: Record<AppErrorCode, ContentfulStatusCode> = {
  validation_failed: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unsupported: 501,
  rate_limited: 429,
  dependency_failed: 502,
  dependency_timeout: 504,
  uncertain_outcome: 503,
  internal: 500,
};

export const onError: ErrorHandler<AppEnv> = (error, c) => {
  const requestId = c.get("requestId") ?? "unknown";
  const safe = isAppError(error)
    ? error
    : new AppError("internal", { cause: error });
  const body: ErrorBody = {
    code: safe.code,
    message: safe.publicMessage,
    requestId,
  };
  c.get("container").logger.error("request.failed", {
    requestId,
    code: safe.code,
    method: c.req.method,
    path: c.req.path,
    retryable: safe.retryable,
    ...(Object.keys(safe.context).length > 0
      ? { errorContext: safe.context }
      : {}),
  });
  return c.json({ error: body }, STATUS_BY_CODE[safe.code]);
};

export const notFound: NotFoundHandler<AppEnv> = (c) => {
  const requestId = c.get("requestId") ?? "unknown";
  const body: ErrorBody = {
    code: "not_found",
    message: "The requested resource was not found.",
    requestId,
  };
  return c.json({ error: body }, 404);
};
