import { z } from "zod";
import { AppError } from "@repo/domain";
import type {
  NotificationSender,
  SendNotificationInput,
} from "@repo/application/v1";

export const RESEND_API_BASE_URL = "https://api.resend.com";

export interface ResendRuntimeConfig {
  readonly apiKey: string;
  readonly from: string;
  readonly to: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
  readonly timeoutMs: number;
}

export interface ResendRuntimeOverrides {
  readonly apiBaseUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

export function createResendRuntime(
  apiKey: string,
  from: string,
  to: string,
  overrides: ResendRuntimeOverrides = {},
): ResendRuntimeConfig {
  return {
    apiKey,
    from,
    to,
    apiBaseUrl: overrides.apiBaseUrl ?? RESEND_API_BASE_URL,
    fetch: overrides.fetch ?? globalThis.fetch.bind(globalThis),
    timeoutMs: overrides.timeoutMs ?? 10_000,
  };
}

const SendResponseSchema = z.object({ id: z.string() });

export function createResendNotificationSender(
  runtime: ResendRuntimeConfig,
): NotificationSender {
  return {
    async send(input: SendNotificationInput): Promise<void> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), runtime.timeoutMs);
      let response: Response;
      try {
        response = await runtime.fetch(
          new URL("/emails", runtime.apiBaseUrl),
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${runtime.apiKey}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              from: runtime.from,
              to: runtime.to,
              subject: input.subject,
              text: input.body,
            }),
            signal: controller.signal,
          },
        );
      } catch (error) {
        throw new AppError(
          error instanceof Error && error.name === "AbortError"
            ? "dependency_timeout"
            : "dependency_failed",
          { cause: error, context: { provider: "resend", operation: "send" } },
        );
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 429) {
        throw new AppError("rate_limited", {
          context: { provider: "resend", operation: "send" },
        });
      }
      if (response.status === 401 || response.status === 403) {
        throw new AppError("unauthenticated", {
          context: { provider: "resend", operation: "send" },
        });
      }
      if (!response.ok) {
        throw new AppError("dependency_failed", {
          context: { provider: "resend", operation: "send", status: response.status },
        });
      }
      let data: unknown;
      try {
        data = await response.json();
      } catch (error) {
        throw new AppError("dependency_failed", {
          cause: error,
          context: { provider: "resend", operation: "send", reason: "invalid_json" },
        });
      }
      const parsed = SendResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new AppError("dependency_failed", {
          cause: parsed.error,
          context: { provider: "resend", operation: "send", reason: "invalid_response" },
        });
      }
    },
  };
}
