import { z } from "zod";

const id = z
  .union([z.string().min(1), z.number().int()])
  .transform((value) => String(value));

const money = z
  .union([z.string(), z.number()])
  .transform((value) => {
    const amount = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("invalid money amount");
    }
    return Math.round(amount * 100);
  });

const optionalTimestamp = z.string().nullish();

const AddressSchema = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  name: z.string().nullish(),
  address1: z.string().nullish(),
  address2: z.string().nullish(),
  city: z.string().nullish(),
  province: z.string().nullish(),
  province_code: z.string().nullish(),
  country: z.string().nullish(),
  country_code: z.string().nullish(),
  zip: z.string().nullish(),
  phone: z.string().nullish(),
});

const CustomerSchema = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  email: z.string().nullish(),
});

const LineItemSchema = z.object({
  id,
  title: z.string().nullish(),
  sku: z.string().nullish(),
  quantity: z.number().int().positive(),
  price: money,
});

export const OrderPayloadSchema = z.object({
  id,
  name: z.string().nullish(),
  email: z.string().nullish(),
  currency: z.string().min(1),
  total_price: money,
  created_at: optionalTimestamp,
  cancelled_at: optionalTimestamp,
  cancel_reason: z.string().nullish(),
  customer: CustomerSchema.nullish(),
  shipping_address: AddressSchema.nullish(),
  line_items: z.array(LineItemSchema).min(1),
});

export const OrderDeletePayloadSchema = z.object({
  id,
  cancel_reason: z.string().nullish(),
});

export type OrderPayload = z.infer<typeof OrderPayloadSchema>;
export type ShopifyAddress = z.infer<typeof AddressSchema>;
