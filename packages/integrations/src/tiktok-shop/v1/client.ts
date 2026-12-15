import { AppError } from "@repo/domain";
import type { TikTokShopRuntimeConfig } from "./config";
import {
  signTikTokShopRequest,
  type TikTokShopQueryValue,
} from "./signer";

const TOKEN_ERROR_CODES = new Set([105001, 105002, 105003, 105004]);

interface TikTokShopEnvelope {
  readonly code?: number;
  readonly message?: string;
  readonly request_id?: string;
  readonly data?: unknown;
}

export interface TikTokShopRequest {
  readonly operation: string;
  readonly method: "GET" | "POST" | "PUT";
  readonly path: string;
  readonly query?: Readonly<Record<string, TikTokShopQueryValue>>;
  readonly body?: unknown;
  readonly accessToken: string;
}

function buildQuery(
  runtime: TikTokShopRuntimeConfig,
  query: Readonly<Record<string, TikTokShopQueryValue>>,
): Record<string, string> {
  const result: Record<string, string> = {
    app_key: runtime.appKey,
    timestamp: String(Math.floor(runtime.now().getTime() / 1000)),
  };
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    result[key] = String(value);
  }
  return result;
}

/**
 * Transport for the TikTok Shop Open API. Request signing covers the exact body
 * bytes that are sent; callers validate the untrusted `data` separately.
 */
export async function tikTokShopRequest(
  runtime: TikTokShopRuntimeConfig,
  request: TikTokShopRequest,
): Promise<unknown> {
  const body =
    request.body === undefined ? null : JSON.stringify(request.body);
  const query = buildQuery(runtime, request.query ?? {});
  const sign = await signTikTokShopRequest({
    path: request.path,
    query,
    body,
    appSecret: runtime.appSecret,
  });

  const url = new URL(request.path, runtime.apiBaseUrl);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set("sign", sign);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), runtime.timeoutMs);

  let response: Response;
  try {
    response = await runtime.fetch(url, {
      method: request.method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-tts-access-token": request.accessToken,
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
        context: { provider: "tiktok", operation: request.operation },
      },
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new AppError("rate_limited", {
      context: { provider: "tiktok", operation: request.operation },
    });
  }
  if (response.status === 401 || response.status === 403) {
    throw new AppError("unauthenticated", {
      context: {
        provider: "tiktok",
        operation: request.operation,
        status: response.status,
      },
    });
  }
  if (!response.ok) {
    throw new AppError("dependency_failed", {
      context: {
        provider: "tiktok",
        operation: request.operation,
        status: response.status,
      },
    });
  }

  let envelope: TikTokShopEnvelope;
  try {
    envelope = (await response.json()) as TikTokShopEnvelope;
  } catch (error) {
    throw new AppError("dependency_failed", {
      cause: error,
      context: {
        provider: "tiktok",
        operation: request.operation,
        reason: "invalid_json",
      },
    });
  }

  if (typeof envelope.code !== "number") {
    throw new AppError("dependency_failed", {
      context: {
        provider: "tiktok",
        operation: request.operation,
        reason: "invalid_envelope",
      },
    });
  }

  if (envelope.code !== 0) {
    const context = {
      provider: "tiktok",
      operation: request.operation,
      providerCode: envelope.code,
      providerMessage: envelope.message?.slice(0, 300) ?? null,
      requestId: envelope.request_id ?? null,
    };
    throw new AppError(
      TOKEN_ERROR_CODES.has(envelope.code) ? "unauthenticated" : "dependency_failed",
      { context },
    );
  }

  return envelope.data ?? {};
}
