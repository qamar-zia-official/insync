import { z } from "zod";

export const WEBHOOK_ACK_STATUSES = [
  "processed",
  "duplicate",
  "ignored",
] as const;

export const WebhookAckSchema = z.object({
  data: z.object({
    status: z.enum(WEBHOOK_ACK_STATUSES),
    deliveryId: z.string(),
  }),
});
export type WebhookAck = z.infer<typeof WebhookAckSchema>;

/**
 * Shippo does not sign tracking webhooks. The payload is only used to find
 * which shipment to re-check; the shipment status is always re-fetched from
 * the Shippo API before any state changes.
 */
export const ShippoWebhookPayloadSchema = z
  .object({
    tracking_number: z.string().nullish(),
    carrier: z.string().nullish(),
    data: z
      .object({
        tracking_number: z.string().nullish(),
        carrier: z.string().nullish(),
      })
      .nullish(),
  })
  .passthrough();
export type ShippoWebhookPayload = z.infer<typeof ShippoWebhookPayloadSchema>;
