import type { Clock } from "../ports/clock.port";
import type { Logger } from "../ports/logger.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type {
  ApplyTrackingUpdate,
  ApplyTrackingUpdateOutcome,
} from "./apply-tracking-update.use-case";

export interface ApplyTrackingWebhookDeps {
  readonly orders: OrderRepository;
  readonly applyTrackingUpdate: ApplyTrackingUpdate;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ApplyTrackingWebhookInput {
  readonly trackingNumber: string;
  readonly traceId: string;
}

export type ApplyTrackingWebhookOutcome =
  | {
      readonly kind: "applied";
      readonly status: "in_transit" | "delivered" | "exception";
    }
  | { readonly kind: "unchanged"; readonly reason: string }
  | { readonly kind: "not_found" }
  | { readonly kind: "shipping_unavailable" };

export type ApplyTrackingWebhook = (
  input: ApplyTrackingWebhookInput,
) => Promise<ApplyTrackingWebhookOutcome>;

export function createApplyTrackingWebhook(
  deps: ApplyTrackingWebhookDeps,
): ApplyTrackingWebhook {
  return async function applyTrackingWebhook(input) {
    const tracked = await deps.orders.findShipmentByTracking(
      input.trackingNumber,
    );
    if (!tracked) {
      deps.logger.warn("order.tracking.webhook_unknown", {
        trackingNumber: input.trackingNumber,
        traceId: input.traceId,
      });
      return { kind: "not_found" };
    }

    const outcome: ApplyTrackingUpdateOutcome = await deps.applyTrackingUpdate({
      organizationId: tracked.organizationId,
      orderId: tracked.orderId,
      trackingNumber: input.trackingNumber,
    });

    if (outcome.kind === "updated") {
      deps.logger.info("order.tracking.webhook_applied", {
        organizationId: tracked.organizationId,
        orderId: tracked.orderId,
        trackingNumber: input.trackingNumber,
        status: outcome.status,
        traceId: input.traceId,
      });
      return { kind: "applied", status: outcome.status };
    }
    if (outcome.kind === "unchanged") {
      return { kind: "unchanged", reason: outcome.reason };
    }
    if (outcome.kind === "shipping_unavailable") {
      return { kind: "shipping_unavailable" };
    }
    return { kind: "not_found" };
  };
}
