import { z } from "zod";
import type {
  InventorySnapshot,
  ChannelScope,
  ProviderInventoryLevel,
  ProviderLocation,
  ProviderProduct,
} from "@repo/domain";
import { AppError } from "@repo/domain";
import type {
  InventorySource,
  ProviderInventoryLevelPage,
  ProviderLocationPage,
  ProviderPageInput,
  ProviderProductPage,
  SetAvailableLevelInput,
} from "@repo/application/v1";
import type {
  ShopifyCredentials,
  ShopifyCredentialsResolver,
  ShopifyRuntimeConfig,
} from "./config";
import { normalizeShopDomain, SHOPIFY_DEFAULT_RUNTIME } from "./config";
import { shopifyGraphql } from "./graphql";
import {
  InventoryItemLevelsPageSchema,
  InventoryItemsPageSchema,
  InventorySetQuantitiesSchema,
  LocationsPageSchema,
  ProductVariantsPageSchema,
  ProductsPageSchema,
  type InventoryItemsPage,
  type LocationsPage,
  type ProductsPage,
} from "./inventory.provider-schema";
import {
  toGid,
  toProviderLevels,
  toProviderLocations,
  toProviderProducts,
} from "./inventory.translate";

const MAX_PAGES = 200;
const SNAPSHOT_PAGE_SIZE = 20;
const MAX_TOP_LEVEL_PAGE_SIZE = 50;
const MAX_LOCATION_PAGE_SIZE = 250;
const MAX_NESTED_PAGE_SIZE = 25;
const NESTED_COST_BUDGET = 800;

interface PageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

interface Extracted<T> {
  readonly pageInfo: PageInfo;
  readonly value: T;
}

function clampLimit(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(max, Math.max(1, Math.trunc(value)));
}

/**
 * Shopify rejects a single query whose requested cost exceeds 1000. Nested
 * connections multiply, so the inner page size is derived from the outer size.
 */
function nestedFirstFor(topLevelFirst: number): number {
  return Math.max(
    1,
    Math.min(
      MAX_NESTED_PAGE_SIZE,
      Math.floor(NESTED_COST_BUDGET / topLevelFirst),
    ),
  );
}

function parseProvider<T>(
  schema: z.ZodType<T>,
  data: unknown,
  operation: string,
): T {
  try {
    return schema.parse(data);
  } catch (error) {
    const issues =
      error instanceof z.ZodError
        ? error.issues.slice(0, 5).map((issue) => ({
            path: issue.path.join("."),
            code: issue.code,
            message: issue.message.slice(0, 200),
          }))
        : null;
    throw new AppError("dependency_failed", {
      cause: error,
      context: {
        provider: "shopify",
        operation,
        reason: "invalid_response",
        ...(issues ? { issues } : {}),
      },
    });
  }
}

const PRODUCTS_QUERY = `#graphql
  query InventoryProducts($first: Int!, $variantsFirst: Int!, $cursor: String) {
    products(first: $first, after: $cursor, sortKey: ID) {
      pageInfo { hasNextPage endCursor }
      edges {
        node {
          id
          title
          status
          updatedAt
          variants(first: $variantsFirst) {
            pageInfo { hasNextPage endCursor }
            edges {
              node {
                id
                title
                sku
                inventoryItem { id tracked }
              }
            }
          }
        }
      }
    }
  }
`;

const PRODUCT_VARIANTS_QUERY = `#graphql
  query InventoryProductVariants($id: ID!, $first: Int!, $cursor: String) {
    product(id: $id) {
      variants(first: $first, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id
            title
            sku
            inventoryItem { id tracked }
          }
        }
      }
    }
  }
`;

const LOCATIONS_QUERY = `#graphql
  query InventoryLocations($first: Int!, $cursor: String) {
    locations(first: $first, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges {
        node { id name isActive }
      }
    }
  }
`;

const INVENTORY_ITEMS_QUERY = `#graphql
  query InventoryLevels($first: Int!, $levelsFirst: Int!, $cursor: String) {
    inventoryItems(first: $first, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges {
        node {
          id
          inventoryLevels(first: $levelsFirst) {
            pageInfo { hasNextPage endCursor }
            edges {
              node {
                updatedAt
                location { id }
                quantities(names: ["available"]) { name quantity }
              }
            }
          }
        }
      }
    }
  }`;

const INVENTORY_ITEM_LEVELS_QUERY = `#graphql
  query InventoryItemLevels($id: ID!, $first: Int!, $cursor: String) {
    inventoryItem(id: $id) {
      inventoryLevels(first: $first, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            updatedAt
            location { id }
            quantities(names: ["available"]) { name quantity }
          }
        }
      }
    }
  }`;

const SET_QUANTITIES_MUTATION = `#graphql
  mutation SetAvailableQuantity($input: InventorySetQuantitiesInput!) {
    inventorySetQuantities(input: $input) {
      userErrors { field message }
    }
  }`;

export interface ShopifyInventorySourceConfig {
  readonly credentials: ShopifyCredentialsResolver;
  readonly runtime?: ShopifyRuntimeConfig;
}

export function createShopifyInventorySource(
  config: ShopifyInventorySourceConfig,
): InventorySource {
  const runtime = config.runtime ?? SHOPIFY_DEFAULT_RUNTIME;

  async function credentialsFor(
    scope: ChannelScope,
  ): Promise<ShopifyCredentials> {
    const credentials = await config.credentials.get(scope);
    if (!credentials) {
      throw new AppError("unauthenticated", {
        context: { provider: "shopify", shop: scope.externalId },
      });
    }
    return {
      shop: normalizeShopDomain(credentials.shop),
      accessToken: credentials.accessToken,
    };
  }

  async function fetchPage<T>(
    operation: string,
    query: string,
    credentials: ShopifyCredentials,
    variables: Readonly<Record<string, unknown>>,
    extract: (data: unknown) => Extracted<T> | Promise<Extracted<T>>,
  ): Promise<Extracted<T>> {
    const data = await shopifyGraphql(runtime, credentials, {
      operation,
      query,
      variables,
    });
    return extract(data);
  }

  async function paginate<T>(
    operation: string,
    query: string,
    credentials: ShopifyCredentials,
    first: number,
    extract: (data: unknown) => Extracted<T> | Promise<Extracted<T>>,
    extraVariables: Readonly<Record<string, unknown>> = {},
  ): Promise<T[]> {
    const values: T[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | null = null;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const variables: Record<string, unknown> = {
        ...extraVariables,
        first,
        ...(cursor ? { cursor } : {}),
      };
      const result = await fetchPage(
        operation,
        query,
        credentials,
        variables,
        extract,
      );
      values.push(result.value);

      if (!result.pageInfo.hasNextPage || !result.pageInfo.endCursor) {
        return values;
      }
      if (seenCursors.has(result.pageInfo.endCursor)) {
        throw new AppError("dependency_failed", {
          context: { provider: "shopify", operation, reason: "cursor_loop" },
        });
      }
      seenCursors.add(result.pageInfo.endCursor);
      cursor = result.pageInfo.endCursor;
    }

    throw new AppError("dependency_failed", {
      context: { provider: "shopify", operation, reason: "page_limit" },
    });
  }

  async function expandProductVariants(
    credentials: ShopifyCredentials,
    page: ProductsPage,
    nestedFirst: number,
  ): Promise<ProductsPage> {
    const edges: ProductsPage["products"]["edges"] = [];

    for (const edge of page.products.edges) {
      let variants = edge.node.variants;
      if (variants.pageInfo.hasNextPage) {
        const allEdges = [...variants.edges];
        const seenCursors = new Set<string>();
        let cursor: string | null = variants.pageInfo.endCursor;

        for (let nestedPage = 0; cursor && nestedPage < MAX_PAGES; nestedPage += 1) {
          if (seenCursors.has(cursor)) {
            throw new AppError("dependency_failed", {
              context: {
                provider: "shopify",
                operation: "inventory.productVariants",
                reason: "cursor_loop",
              },
            });
          }
          seenCursors.add(cursor);

          const result = await fetchPage(
            "inventory.productVariants",
            PRODUCT_VARIANTS_QUERY,
            credentials,
            { id: edge.node.id, first: nestedFirst, cursor },
            (data) => {
              const parsed = parseProvider(
                ProductVariantsPageSchema,
                data,
                "inventory.productVariants",
              );
              const connection = parsed.product?.variants;
              if (!connection) {
                return {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  value: [] as typeof allEdges,
                };
              }
              return {
                pageInfo: connection.pageInfo,
                value: connection.edges,
              };
            },
          );
          allEdges.push(...result.value);
          cursor =
            result.pageInfo.hasNextPage && result.pageInfo.endCursor
              ? result.pageInfo.endCursor
              : null;
        }

        if (cursor) {
          throw new AppError("dependency_failed", {
            context: {
              provider: "shopify",
              operation: "inventory.productVariants",
              reason: "page_limit",
            },
          });
        }
        variants = {
          ...variants,
          edges: allEdges,
          pageInfo: { hasNextPage: false, endCursor: null },
        };
      }
      edges.push({ ...edge, node: { ...edge.node, variants } });
    }

    return { products: { ...page.products, edges } };
  }

  async function expandInventoryLevels(
    credentials: ShopifyCredentials,
    page: InventoryItemsPage,
    nestedFirst: number,
  ): Promise<InventoryItemsPage> {
    const edges: InventoryItemsPage["inventoryItems"]["edges"] = [];

    for (const edge of page.inventoryItems.edges) {
      let levels = edge.node.inventoryLevels;
      if (levels.pageInfo.hasNextPage) {
        const allEdges = [...levels.edges];
        const seenCursors = new Set<string>();
        let cursor: string | null = levels.pageInfo.endCursor;

        for (let nestedPage = 0; cursor && nestedPage < MAX_PAGES; nestedPage += 1) {
          if (seenCursors.has(cursor)) {
            throw new AppError("dependency_failed", {
              context: {
                provider: "shopify",
                operation: "inventory.itemLevels",
                reason: "cursor_loop",
              },
            });
          }
          seenCursors.add(cursor);

          const result = await fetchPage(
            "inventory.itemLevels",
            INVENTORY_ITEM_LEVELS_QUERY,
            credentials,
            { id: edge.node.id, first: nestedFirst, cursor },
            (data) => {
              const parsed = parseProvider(
                InventoryItemLevelsPageSchema,
                data,
                "inventory.itemLevels",
              );
              const connection = parsed.inventoryItem?.inventoryLevels;
              if (!connection) {
                return {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  value: [] as typeof allEdges,
                };
              }
              return {
                pageInfo: connection.pageInfo,
                value: connection.edges,
              };
            },
          );
          allEdges.push(...result.value);
          cursor =
            result.pageInfo.hasNextPage && result.pageInfo.endCursor
              ? result.pageInfo.endCursor
              : null;
        }

        if (cursor) {
          throw new AppError("dependency_failed", {
            context: {
              provider: "shopify",
              operation: "inventory.itemLevels",
              reason: "page_limit",
            },
          });
        }
        levels = {
          ...levels,
          edges: allEdges,
          pageInfo: { hasNextPage: false, endCursor: null },
        };
      }
      edges.push({ ...edge, node: { ...edge.node, inventoryLevels: levels } });
    }

    return { inventoryItems: { ...page.inventoryItems, edges } };
  }

  async function fetchProductsPage(
    input: ProviderPageInput,
  ): Promise<ProviderProductPage> {
    const credentials = await credentialsFor(input.scope);
    const first = clampLimit(input.limit, MAX_TOP_LEVEL_PAGE_SIZE);
    const variantsFirst = nestedFirstFor(first);
    const result = await fetchPage(
      "inventory.products",
      PRODUCTS_QUERY,
      credentials,
      {
        first,
        variantsFirst,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      },
      (data) => {
        const parsed = parseProvider(
          ProductsPageSchema,
          data,
          "inventory.products",
        );
        return { pageInfo: parsed.products.pageInfo, value: parsed };
      },
    );
    const expanded = await expandProductVariants(
      credentials,
      result.value,
      variantsFirst,
    );
    return {
      items: toProviderProducts(expanded),
      nextCursor: result.pageInfo.hasNextPage
        ? result.pageInfo.endCursor
        : null,
    };
  }

  async function fetchLocationsPage(
    input: ProviderPageInput,
  ): Promise<ProviderLocationPage> {
    const credentials = await credentialsFor(input.scope);
    const first = clampLimit(input.limit, MAX_LOCATION_PAGE_SIZE);
    const result = await fetchPage(
      "inventory.locations",
      LOCATIONS_QUERY,
      credentials,
      {
        first,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      },
      (data) => {
        const parsed = parseProvider(
          LocationsPageSchema,
          data,
          "inventory.locations",
        );
        return { pageInfo: parsed.locations.pageInfo, value: parsed };
      },
    );
    return {
      items: toProviderLocations(result.value),
      nextCursor: result.pageInfo.hasNextPage
        ? result.pageInfo.endCursor
        : null,
    };
  }

  async function fetchInventoryLevelsPage(
    input: ProviderPageInput,
  ): Promise<ProviderInventoryLevelPage> {
    const credentials = await credentialsFor(input.scope);
    const first = clampLimit(input.limit, MAX_TOP_LEVEL_PAGE_SIZE);
    const levelsFirst = nestedFirstFor(first);
    const result = await fetchPage(
      "inventory.levels",
      INVENTORY_ITEMS_QUERY,
      credentials,
      {
        first,
        levelsFirst,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      },
      (data) => {
        const parsed = parseProvider(
          InventoryItemsPageSchema,
          data,
          "inventory.levels",
        );
        return { pageInfo: parsed.inventoryItems.pageInfo, value: parsed };
      },
    );
    const expanded = await expandInventoryLevels(
      credentials,
      result.value,
      levelsFirst,
    );
    return {
      items: toProviderLevels(expanded),
      nextCursor: result.pageInfo.hasNextPage
        ? result.pageInfo.endCursor
        : null,
    };
  }

  return {
    async fetchSnapshot(input): Promise<InventorySnapshot> {
      const credentials = await credentialsFor(input.scope);
      const nestedFirst = nestedFirstFor(SNAPSHOT_PAGE_SIZE);

      const productPages = await paginate(
        "inventory.products",
        PRODUCTS_QUERY,
        credentials,
        SNAPSHOT_PAGE_SIZE,
        async (data) => {
          const parsed = parseProvider(
            ProductsPageSchema,
            data,
            "inventory.products",
          );
          const expanded = await expandProductVariants(
            credentials,
            parsed,
            nestedFirst,
          );
          return {
            pageInfo: expanded.products.pageInfo,
            value: expanded,
          };
        },
        { variantsFirst: nestedFirst },
      );
      const locationPages = await paginate(
        "inventory.locations",
        LOCATIONS_QUERY,
        credentials,
        MAX_LOCATION_PAGE_SIZE,
        (data) => {
          const parsed = parseProvider(
            LocationsPageSchema,
            data,
            "inventory.locations",
          );
          return { pageInfo: parsed.locations.pageInfo, value: parsed };
        },
      );
      const itemPages = await paginate(
        "inventory.levels",
        INVENTORY_ITEMS_QUERY,
        credentials,
        SNAPSHOT_PAGE_SIZE,
        async (data) => {
          const parsed = parseProvider(
            InventoryItemsPageSchema,
            data,
            "inventory.levels",
          );
          const expanded = await expandInventoryLevels(
            credentials,
            parsed,
            nestedFirst,
          );
          return {
            pageInfo: expanded.inventoryItems.pageInfo,
            value: expanded,
          };
        },
        { levelsFirst: nestedFirst },
      );
      return {
        products: productPages.flatMap(toProviderProducts),
        locations: locationPages.flatMap(toProviderLocations),
        levels: itemPages.flatMap(toProviderLevels),
      };
    },

    fetchProductsPage,
    fetchLocationsPage,
    fetchInventoryLevelsPage,

    async setAvailableLevel(input: SetAvailableLevelInput): Promise<void> {
      const credentials = await credentialsFor(input.scope);
      const data = await shopifyGraphql(runtime, credentials, {
        operation: "inventory.setAvailable",
        query: SET_QUANTITIES_MUTATION,
        variables: {
          input: {
            name: "available",
            reason: "correction",
            ignoreCompareQuantity: true,
            quantities: [
              {
                inventoryItemId: toGid(
                  "InventoryItem",
                  input.inventoryItemExternalId,
                ),
                locationId: toGid("Location", input.locationExternalId),
                quantity: input.available,
              },
            ],
          },
        },
      });

      const parsed = parseProvider(
        InventorySetQuantitiesSchema,
        data,
        "inventory.setAvailable",
      );
      const userErrors = parsed.inventorySetQuantities.userErrors;
      if (userErrors.length > 0) {
        throw new AppError("validation_failed", {
          context: {
            provider: "shopify",
            operation: "inventory.setAvailable",
            userErrorCount: userErrors.length,
          },
        });
      }
    },
  };
}
