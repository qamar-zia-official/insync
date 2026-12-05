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
