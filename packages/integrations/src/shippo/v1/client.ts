import { AppError } from "@repo/domain";
import type { ShippoRuntimeConfig } from "./config";

interface ShippoErrorEnvelope {
  readonly message?: unknown;
  readonly detail?: unknown;
  readonly source?: unknown;
}

export interface ShippoRequest {
  readonly operation: string;
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly body?: unknown;
}

export async function shippoRequest(
  runtime: ShippoRuntimeConfig,
  request: ShippoRequest,
): Promise<unknown> {
  const body = request.body === undefined ? null : JSON.stringify(request.body);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), runtime.timeoutMs);

  let response: Response;
  try {
    response = await runtime.fetch(new URL(request.path, runtime.apiBaseUrl), {
      method: request.method,
      headers: {
        authorization: `ShippoToken ${runtime.token}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      ...(body === null ? {} : { body }),
      signal: controller.signal,
    });
  } catch (error) {
    throw new AppError(
      error instanceof Error && error.name === "AbortError"
        ? "dependency_timeout"
        : "dependency_failed",
      {
        cause: error,
        context: { provider: "shippo", operation: request.operation },
      },
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new AppError("rate_limited", {
      context: { provider: "shippo", operation: request.operation },
    });
  }
  if (response.status === 401 || response.status === 403) {
    throw new AppError("unauthenticated", {
      context: { provider: "shippo", operation: request.operation },
    });
  }
  if (!response.ok) {
    let message: string | null = null;
    try {
      const text = await response.text();
      try {
        const envelope = JSON.parse(text) as ShippoErrorEnvelope;
        if (typeof envelope.message === "string") message = envelope.message;
        else if (typeof envelope.detail === "string") message = envelope.detail;
        else message = text;
      } catch {
        message = text;
      }
    } catch {
      message = null;
    }
    throw new AppError("dependency_failed", {
      context: {
        provider: "shippo",
        operation: request.operation,
        status: response.status,
        providerMessage: message?.slice(0, 300) ?? null,
      },
    });
  }

  try {
    return await response.json();
  } catch (error) {
    throw new AppError("dependency_failed", {
      cause: error,
      context: {
        provider: "shippo",
        operation: request.operation,
        reason: "invalid_json",
      },
    });
  }
}
