import { assertNever } from "./assert-never";

/** Processing lifecycle of an inbound provider webhook delivery. */

export const WEBHOOK_EVENT_STATUSES = [
  "received",
  "processing",
  "processed",
  "failed",
  "duplicate",
] as const;

export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

export const WEBHOOK_TRANSITIONS: Record<
  WebhookEventStatus,
  readonly WebhookEventStatus[]
> = {
  received: ["processing", "processed", "failed", "duplicate"],
  processing: ["processed", "failed"],
  processed: [],
  failed: [],
  duplicate: [],
};

export function canTransitionWebhook(
  from: WebhookEventStatus,
  to: WebhookEventStatus,
): boolean {
  return WEBHOOK_TRANSITIONS[from].includes(to);
}

export function describeWebhookStatus(status: WebhookEventStatus): string {
  switch (status) {
    case "received":
      return "The event was accepted and is waiting to be processed.";
    case "processing":
      return "The event is being processed.";
    case "processed":
      return "The event was applied.";
    case "failed":
      return "The event failed and can be retried.";
    case "duplicate":
      return "The event was already received.";
    default:
      return assertNever(status);
  }
}
