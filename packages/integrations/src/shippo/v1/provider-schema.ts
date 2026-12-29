import { z } from "zod";

const amountCents = z
  .union([z.string(), z.number()])
  .transform((value) => {
    const amount = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("invalid rate amount");
    }
    return Math.round(amount * 100);
  });

export const ShippoRateSchema = z.object({
  object_id: z.string().min(1),
  amount: amountCents,
  currency: z.string().min(1),
  provider: z.string().min(1),
  servicelevel: z
    .object({
      name: z.string().nullish(),
      token: z.string().nullish(),
    })
    .nullish(),
  estimated_days: z.number().nullish(),
  duration_terms: z.string().nullish(),
});

export const ShippoShipmentResponseSchema = z.object({
  rates: z.array(ShippoRateSchema),
});

export const ShippoTransactionResponseSchema = z.object({
  object_id: z.string().min(1),
  status: z.string(),
  tracking_number: z.string().nullish(),
  tracking_url: z.string().nullish(),
  label_url: z.string().nullish(),
});

export const ShippoTrackSchema = z.object({
  tracking_number: z.string().min(1),
  carrier: z.string().min(1),
  tracking_status: z
    .object({ status: z.string() })
    .nullish(),
});

export type ShippoRate = z.infer<typeof ShippoRateSchema>;
export type ShippoTransaction = z.infer<
  typeof ShippoTransactionResponseSchema
>;
export type ShippoTrack = z.infer<typeof ShippoTrackSchema>;
