import { AppError } from "@repo/domain";
import { z } from "zod";
import { SHOPIFY_API_VERSION } from "./config";

/**
 * Webhook topics this app consumes, registered on every install so the store
 * pushes order events to our webhook endpoint instead of us polling.
 */
export const SHOPIFY_WEBHOOK_TOPICS = [
  "orders/create",
  "orders/updated",
  "orders/cancelled",
  "orders/delete",
  "app/uninstalled",
] as const;

export interface RegisterShopifyWebhooksInput {
  readonly shopDomain: string;
  readonly accessToken: string;
  /** Public base URL of this API, e.g. https://3000.kinetous.com */
  readonly baseUrl: string;
  /** Webhook endpoint path on our API. */
  readonly path?: string;
  readonly topics?: readonly string[];
  readonly apiVersion?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

export interface ShopifyWebhookRegistrationResult {
  readonly registered: readonly string[];
  readonly alreadyRegistered: readonly string[];
  readonly address: string;
}

const WebhookSubscriptionSchema = z.object({
  webhook: z.object({
    id: z.union([z.string(), z.number()]),
    topic: z.string(),
    address: z.string(),
  }),
});

function isAlreadyRegistered(status: number, body: string): boolean {
  return status === 422 && body.toLowerCase().includes("already been taken");
}

export function registerShopifyWebhooks(
  input: RegisterShopifyWebhooksInput,
): Promise<ShopifyWebhookRegistrationResult> {
  const fetchImpl = input.fetch ?? globalThis.fetch.bind(globalThis);
  const apiVersion = input.apiVersion ?? SHOPIFY_API_VERSION;
  const path = input.path ?? "/v1/webhooks/shopify";
  const topics = [...(input.topics ?? SHOPIFY_WEBHOOK_TOPICS)];
  const address = `${input.baseUrl.replace(/\/$/, "")}${path}`;

  async function registerTopic(
    topic: string,
  ): Promise<"registered" | "already-registered"> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 15_000);

    let response: Response;
    try {
      response = await fetchImpl(
        `https://${input.shopDomain}/admin/api/${apiVersion}/webhooks.json`,
        {
          method: "POST",
          headers: {
            "X-Shopify-Access-Token": input.accessToken,
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            webhook: { topic, address, format: "json" },
          }),
          signal: controller.signal,
        },
      );
    } catch (error) {
      throw new AppError(
        error instanceof Error && error.name === "AbortError"
          ? "dependency_timeout"
          : "dependency_failed",
        {
          cause: error,
          context: {
            provider: "shopify",
            operation: "webhooks.register",
            topic,
          },
        },
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text().catch(() => "");

    if (response.ok) {
      const parsed = WebhookSubscriptionSchema.safeParse(
        text ? JSON.parse(text) : undefined,
      );
      if (!parsed.success) {
        throw new AppError("dependency_failed", {
          context: {
            provider: "shopify",
            operation: "webhooks.register",
            topic,
            reason: "invalid_response",
          },
        });
      }
      return "registered";
    }

    if (isAlreadyRegistered(response.status, text)) {
      return "already-registered";
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError("unauthenticated", {
        context: {
          provider: "shopify",
          operation: "webhooks.register",
          topic,
          status: response.status,
          providerMessage: text.slice(0, 300) || null,
        },
      });
    }

    throw new AppError("dependency_failed", {
      context: {
        provider: "shopify",
        operation: "webhooks.register",
        topic,
        status: response.status,
        providerMessage: text.slice(0, 300) || null,
      },
    });
  }

  return (async () => {
    const registered: string[] = [];
    const alreadyRegistered: string[] = [];
    for (const topic of topics) {
      const outcome = await registerTopic(topic);
      if (outcome === "registered") registered.push(topic);
      else alreadyRegistered.push(topic);
    }
    return { registered, alreadyRegistered, address };
  })();
}
