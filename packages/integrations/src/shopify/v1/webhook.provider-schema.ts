import { z } from "zod";

const id = z
  .union([z.string().min(1), z.number().int()])
  .transform((value) => String(value));

const optionalTimestamp = z.string().nullish();

export const LevelUpdatePayloadSchema = z.object({
  inventory_item_id: id,
  location_id: id,
  available: z.number(),
  updated_at: optionalTimestamp,
});

export const LevelConnectPayloadSchema = z.object({
  inventory_item_id: id,
  location_id: id,
  available: z.number().nullish(),
  updated_at: optionalTimestamp,
});

export const LevelDisconnectPayloadSchema = z.object({
  inventory_item_id: id,
  location_id: id,
});

export const InventoryItemUpdatePayloadSchema = z.object({
  id,
  sku: z.string().nullish(),
  tracked: z.boolean().nullish(),
});

export const ProductPayloadSchema = z.object({
  id,
  title: z.string().nullish(),
  status: z.string().nullish(),
  updated_at: optionalTimestamp,
  variants: z
    .array(
      z.object({
        id,
        title: z.string().nullish(),
        sku: z.string().nullish(),
        inventory_item_id: id.nullish(),
        inventory_management: z.string().nullish(),
      }),
    )
    .nullish(),
});

export const ProductDeletePayloadSchema = z.object({ id });

export const LocationPayloadSchema = z.object({
  id,
  name: z.string().nullish(),
  active: z.boolean().nullish(),
});

export const LocationDeletePayloadSchema = z.object({ id });

export type LevelUpdatePayload = z.infer<typeof LevelUpdatePayloadSchema>;
export type LevelConnectPayload = z.infer<typeof LevelConnectPayloadSchema>;
export type LevelDisconnectPayload = z.infer<typeof LevelDisconnectPayloadSchema>;
export type InventoryItemUpdatePayload = z.infer<
  typeof InventoryItemUpdatePayloadSchema
>;
export type ProductPayload = z.infer<typeof ProductPayloadSchema>;
export type LocationPayload = z.infer<typeof LocationPayloadSchema>;
