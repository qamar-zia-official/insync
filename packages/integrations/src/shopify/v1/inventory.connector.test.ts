import { describe, expect, test } from "bun:test";
import { AppError, type ChannelScope } from "@repo/domain";
import { createShopifyInventorySource } from "./inventory.connector";

const SCOPE: ChannelScope = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  provider: "shopify",
  externalId: "demo.myshopify.com",
};

interface CapturedRequest {
  readonly operation: string;
  readonly variables: Record<string, unknown>;
}

function operationOf(query: string): string {
  if (query.includes("InventoryProductVariants")) return "variants";
  if (query.includes("InventoryProducts")) return "products";
  if (query.includes("InventoryItemLevels")) return "itemLevels";
  if (query.includes("InventoryLevels")) return "levels";
  if (query.includes("InventoryLocations")) return "locations";
  if (query.includes("SetAvailableQuantity")) return "setAvailable";
  return "unknown";
}

function createSource(handler: (request: CapturedRequest) => unknown) {
  const requests: CapturedRequest[] = [];
  const fetchMock = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    const request = {
      operation: operationOf(body.query),
      variables: body.variables,
    };
    requests.push(request);
    return new Response(JSON.stringify(handler(request)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const source = createShopifyInventorySource({
    credentials: {
      async get() {
        return { shop: SCOPE.externalId, accessToken: "token" };
      },
    },
    runtime: {
      apiVersion: "2026-10",
      fetch: fetchMock,
      timeoutMs: 1_000,
    },
  });

  return { source, requests };
}

describe("Shopify inventory connector", () => {
  test("returns empty collections when Shopify omits connection data", async () => {
    const { source, requests } = createSource(() => ({ data: {} }));

    const snapshot = await source.fetchSnapshot({ scope: SCOPE });

    expect(snapshot).toEqual({ products: [], locations: [], levels: [] });
    expect(requests.map((request) => request.operation)).toEqual([
      "products",
      "locations",
      "levels",
    ]);
  });

  test("paginates nested product variants without exceeding the query cost budget", async () => {
    const { source, requests } = createSource((request) => {
      if (request.operation === "products") {
        return {
          data: {
            products: {
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    id: "gid://shopify/Product/1",
                    title: "Shirt",
                    status: "ACTIVE",
                    updatedAt: "2026-11-01T00:00:00.000Z",
                    variants: {
                      pageInfo: { hasNextPage: true, endCursor: "v1" },
                      edges: [
                        {
                          node: {
                            id: "gid://shopify/ProductVariant/10",
                            title: "Small",
                            sku: "SHIRT-S",
                            inventoryItem: {
                              id: "gid://shopify/InventoryItem/100",
                              tracked: true,
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        };
      }
      return {
        data: {
          product: {
            variants: {
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    id: "gid://shopify/ProductVariant/11",
                    title: "Large",
                    sku: null,
                    inventoryItem: null,
                  },
                },
              ],
            },
          },
        },
      };
    });

    const page = await source.fetchProductsPage({
      scope: SCOPE,
      limit: 50,
      cursor: null,
    });

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.variants.map((variant) => variant.externalId)).toEqual([
      "10",
      "11",
    ]);
    expect(page.nextCursor).toBeNull();
    expect(requests[0]?.variables).toEqual({ first: 50, variantsFirst: 16 });
    expect(requests[1]?.variables).toEqual({
      id: "gid://shopify/Product/1",
      first: 16,
      cursor: "v1",
    });
  });

  test("paginates nested inventory levels and tolerates missing quantities", async () => {
    const { source, requests } = createSource((request) => {
      if (request.operation === "levels") {
        return {
          data: {
            inventoryItems: {
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    id: "gid://shopify/InventoryItem/100",
                    inventoryLevels: {
                      pageInfo: { hasNextPage: true, endCursor: "l1" },
                      edges: [
                        {
                          node: {
                            updatedAt: null,
                            location: { id: "gid://shopify/Location/5" },
                            quantities: null,
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        };
      }
      return {
        data: {
          inventoryItem: {
            inventoryLevels: {
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    updatedAt: "2026-11-01T00:00:00.000Z",
                    location: { id: "gid://shopify/Location/6" },
                    quantities: [{ name: "available", quantity: 4 }],
                  },
                },
              ],
            },
          },
        },
      };
    });

    const page = await source.fetchInventoryLevelsPage({
      scope: SCOPE,
      limit: 25,
      cursor: null,
    });

    expect(page.items).toEqual([
      {
        inventoryItemExternalId: "100",
        locationExternalId: "5",
        available: 0,
        updatedAt: null,
      },
      {
        inventoryItemExternalId: "100",
        locationExternalId: "6",
        available: 4,
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    ]);
    expect(requests[1]?.variables).toEqual({
      id: "gid://shopify/InventoryItem/100",
      first: 25,
      cursor: "l1",
    });
  });

  test("surfaces GraphQL error messages in the AppError context", async () => {
    const { source } = createSource(() => ({
      errors: [
        {
          message: "Field 'nope' doesn't exist on type 'Location'",
          extensions: { code: "GRAPHQL_VALIDATION_FAILED" },
        },
      ],
    }));

    try {
      await source.fetchLocationsPage({
        scope: SCOPE,
        limit: 10,
        cursor: null,
      });
      throw new Error("expected fetchLocationsPage to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      if (error instanceof AppError) {
        expect(error.code).toBe("dependency_failed");
        expect(error.context.graphQlErrors).toEqual([
          {
            code: "GRAPHQL_VALIDATION_FAILED",
            message: "Field 'nope' doesn't exist on type 'Location'",
          },
        ]);
      }
    }
  });

  test("reports invalid provider responses with field paths", async () => {
    const { source } = createSource(() => ({
      data: {
        locations: {
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [{ node: { id: "gid://shopify/Location/5" } }],
        },
      },
    }));

    try {
      await source.fetchLocationsPage({
        scope: SCOPE,
        limit: 10,
        cursor: null,
      });
      throw new Error("expected fetchLocationsPage to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      if (error instanceof AppError) {
        expect(error.code).toBe("dependency_failed");
        expect(error.context.reason).toBe("invalid_response");
        expect(error.context.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: "locations.edges.0.node.name" }),
          ]),
        );
      }
    }
  });
});
