import { AppError } from "@repo/domain";
import type { ShopifyCredentials, ShopifyRuntimeConfig } from "./config";
import { normalizeShopDomain } from "./config";

interface GraphqlError {
  readonly message?: string;
  readonly extensions?: { readonly code?: string };
}

interface GraphqlEnvelope {
  readonly data?: unknown;
  readonly errors?: readonly GraphqlError[];
}

function describeGraphqlErrors(errors: readonly GraphqlError[]) {
  return errors.slice(0, 5).map((error) => ({
    code: error.extensions?.code ?? null,
    message: error.message?.slice(0, 300) ?? null,
  }));
}

export interface ShopifyGraphqlRequest {
  readonly operation: string;
  readonly query: string;
  readonly variables?: Readonly<Record<string, unknown>>;
}

/**
 * Minimal Shopify Admin GraphQL transport. Provider responses are untrusted:
 * callers must validate `data` with a Zod schema.
 */
export async function shopifyGraphql(
  runtime: ShopifyRuntimeConfig,
  credentials: ShopifyCredentials,
  request: ShopifyGraphqlRequest,
): Promise<unknown> {
  const shop = normalizeShopDomain(credentials.shop);
  const url = `https://${shop}/admin/api/${runtime.apiVersion}/graphql.json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), runtime.timeoutMs);

  let response: Response;
  try {
    response = await runtime.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shopify-access-token": credentials.accessToken,
      },
      body: JSON.stringify({
        query: request.query,
        variables: request.variables ?? {},
      }),
      signal: controller.signal,
    });
  } catch (error) {
    throw new AppError(
      error instanceof Error && error.name === "AbortError"
        ? "dependency_timeout"
        : "dependency_failed",
      { cause: error, context: { provider: "shopify", operation: request.operation } },
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new AppError("rate_limited", {
      context: { provider: "shopify", operation: request.operation },
    });
  }
  if (response.status === 401 || response.status === 403) {
    throw new AppError("unauthenticated", {
      context: { provider: "shopify", operation: request.operation },
    });
  }
  if (!response.ok) {
    throw new AppError("dependency_failed", {
      context: {
        provider: "shopify",
        operation: request.operation,
        status: response.status,
      },
    });
  }

  let envelope: GraphqlEnvelope;
  try {
    envelope = (await response.json()) as GraphqlEnvelope;
  } catch (error) {
    throw new AppError("dependency_failed", {
      cause: error,
      context: { provider: "shopify", operation: request.operation },
    });
  }

  if (envelope.errors && envelope.errors.length > 0) {
    const codes = envelope.errors.map((error) => error.extensions?.code);
    if (codes.includes("THROTTLED")) {
      throw new AppError("rate_limited", {
        context: {
          provider: "shopify",
          operation: request.operation,
          graphQlErrors: describeGraphqlErrors(envelope.errors),
        },
      });
    }
    throw new AppError("dependency_failed", {
      context: {
        provider: "shopify",
        operation: request.operation,
        graphQlErrors: describeGraphqlErrors(envelope.errors),
      },
    });
  }
  if (envelope.data === undefined || envelope.data === null) {
    throw new AppError("dependency_failed", {
      context: { provider: "shopify", operation: request.operation },
    });
  }

  return envelope.data;
}
