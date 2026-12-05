import { z } from "zod";

const pageInfo = z.object({
  hasNextPage: z.boolean().default(false),
  endCursor: z.string().nullable().default(null),
});

function connection<T extends z.ZodTypeAny>(node: T) {
  return z.object({
    pageInfo: pageInfo
      .nullish()
      .transform((value) => value ?? { hasNextPage: false, endCursor: null }),
    edges: z
      .array(z.object({ node }))
      .nullish()
      .transform((value) => value ?? []),
  });
}

function connectionField<T extends z.ZodTypeAny>(node: T) {
  const schema = connection(node);
  return schema
    .nullish()
    .transform((value) => value ?? schema.parse({}));
}

export const ProductVariantNodeSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  sku: z.string().nullable(),
  inventoryItem: z
    .object({
      id: z.string().min(1),
      tracked: z.boolean(),
    })
    .nullable(),
});

const productNode = z.object({
  id: z.string().min(1),
  title: z.string(),
  status: z.string(),
  updatedAt: z.string().nullable(),
  variants: connectionField(ProductVariantNodeSchema),
});

export const ProductsPageSchema = z.object({
  products: connectionField(productNode),
});

export const ProductVariantsPageSchema = z.object({
  product: z
    .object({
      variants: connectionField(ProductVariantNodeSchema),
    })
    .nullable(),
});

export const InventoryLevelNodeSchema = z.object({
  updatedAt: z.string().nullable(),
  location: z.object({ id: z.string().min(1) }),
  quantities: z
    .array(
      z.object({
        name: z.string(),
        quantity: z.number(),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
});

export const InventoryItemsPageSchema = z.object({
  inventoryItems: connectionField(
    z.object({
      id: z.string().min(1),
      inventoryLevels: connectionField(InventoryLevelNodeSchema),
    }),
  ),
});

export const InventoryItemLevelsPageSchema = z.object({
  inventoryItem: z
    .object({
      inventoryLevels: connectionField(InventoryLevelNodeSchema),
    })
    .nullable(),
});

export const LocationsPageSchema = z.object({
  locations: connectionField(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      isActive: z.boolean(),
    }),
  ),
});

export const InventorySetQuantitiesSchema = z.object({
  inventorySetQuantities: z.object({
    userErrors: z.array(
      z.object({
        field: z.array(z.string()).nullable().optional(),
        message: z.string(),
      }),
    ),
  }),
});

export type ProductsPage = z.infer<typeof ProductsPageSchema>;
export type ProductVariantsPage = z.infer<typeof ProductVariantsPageSchema>;
export type InventoryItemsPage = z.infer<typeof InventoryItemsPageSchema>;
export type InventoryItemLevelsPage = z.infer<
  typeof InventoryItemLevelsPageSchema
>;
export type LocationsPage = z.infer<typeof LocationsPageSchema>;
