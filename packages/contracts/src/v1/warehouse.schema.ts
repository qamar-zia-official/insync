import { z } from "zod";
import { ShippingAddressSchema } from "./order.schema";

export const WarehouseSchema = z.object({
  id: z.string(),
  organizationId: z.string().uuid(),
  name: z.string(),
  address: ShippingAddressSchema,
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Warehouse = z.infer<typeof WarehouseSchema>;

export const CreateWarehouseRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  address: ShippingAddressSchema,
});
export type CreateWarehouseRequest = z.infer<
  typeof CreateWarehouseRequestSchema
>;

export const CreateWarehouseResponseSchema = z.object({
  data: WarehouseSchema,
});
export type CreateWarehouseResponse = z.infer<
  typeof CreateWarehouseResponseSchema
>;

export const ListWarehousesResponseSchema = z.object({
  data: z.array(WarehouseSchema),
});
export type ListWarehousesResponse = z.infer<
  typeof ListWarehousesResponseSchema
>;
