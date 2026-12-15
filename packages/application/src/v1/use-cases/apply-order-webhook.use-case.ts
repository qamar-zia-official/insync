import type { ChannelScope, ProviderKey } from "@repo/domain";
import { assertNever } from "@repo/domain";
import { describeFault } from "../errors";
import type { ChannelRepository } from "../ports/channel.repository.port";
import type { Clock } from "../ports/clock.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { Logger } from "../ports/logger.port";
import {
  orderSourceForProvider,
  type OrderWebhookEvent,
} from "../ports/order-webhook.port";
import type { OrderRepository } from "../ports/order.repository.port";
import type { WebhookEventRepository } from "../ports/webhook-event.repository.port";
import type { CancelOrder } from "./cancel-order.use-case";
import type { IngestOrders } from "./ingest-orders.use-case";

export interface ApplyOrderWebhookDeps {
  readonly channels: ChannelRepository;
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly webhookEvents: WebhookEventRepository;
  readonly ingestOrders: IngestOrders;
  readonly cancelOrder: CancelOrder;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ApplyOrderWebhookInput {
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly deliveryId: string;
  readonly eventId: string | null;
  readonly topic: string;
  readonly event: OrderWebhookEvent;
  readonly traceId: string;
}

export type ApplyOrderWebhookOutcome =
  | { readonly kind: "applied" }
  | { readonly kind: "duplicate" }
  | { readonly kind: "ignored" }
  | { readonly kind: "unknown_channel" }
  | { readonly kind: "unknown_order" };

export type ApplyOrderWebhook = (
  input: ApplyOrderWebhookInput,
) => Promise<ApplyOrderWebhookOutcome>;

export function createApplyOrderWebhook(
  deps: ApplyOrderWebhookDeps,
): ApplyOrderWebhook {
  return async function applyOrderWebhook(input) {
    const channel = await deps.channels.findByProviderExternalId(
      input.provider,
      input.externalId,
    );
    if (!channel) {
      deps.logger.warn("order.webhook.unknown_channel", {
        provider: input.provider,
        externalId: input.externalId,
        deliveryId: input.deliveryId,
        traceId: input.traceId,
      });
      return { kind: "unknown_channel" };
    }

    const scope: ChannelScope = {
      organizationId: channel.organizationId,
      provider: input.provider,
      externalId: input.externalId,
    };

    const claim = await deps.webhookEvents.claim({
      scope,
      deliveryId: input.deliveryId,
      eventId: input.eventId,
      topic: input.topic,
      receivedAt: deps.clock.now().toISOString(),
    });
    if (claim.kind === "unknown_channel") {
      return { kind: "unknown_channel" };
    }
    if (claim.kind === "duplicate") {
      deps.logger.info("order.webhook.duplicate", {
        provider: input.provider,
        organizationId: channel.organizationId,
        externalId: input.externalId,
        deliveryId: input.deliveryId,
        traceId: input.traceId,
      });
      return { kind: "duplicate" };
    }

    try {
      const source = orderSourceForProvider(input.provider);

      switch (input.event.kind) {
        case "order_upserted": {
          const outcome = await deps.ingestOrders({
            organizationId: channel.organizationId,
            source,
            channelId: channel.id,
            submitToWms: true,
            warehouseId: input.event.order.warehouseId,
            shippingPreference: null,
            orders: [input.event.order],
            actor: "provider:webhook",
          });
          if (outcome.kind === "organization_not_found") {
            throw new Error("channel organization is missing");
          }
          break;
        }
        case "order_cancelled": {
          const order = await deps.orders.findByExternalId(
            channel.organizationId,
            source,
            input.event.externalOrderId,
          );
          if (!order) {
            await deps.exceptions.create({
              organizationId: channel.organizationId,
              orderId: null,
              type: "unknown_order",
              message: "A cancellation arrived for an unknown order.",
              details: {
                externalOrderId: input.event.externalOrderId,
                deliveryId: input.deliveryId,
              },
              createdAt: deps.clock.now().toISOString(),
            });
            await deps.webhookEvents.markProcessed(
              scope,
              claim.id,
              deps.clock.now().toISOString(),
            );
            deps.logger.warn("order.webhook.cancel.unknown_order", {
              provider: input.provider,
              organizationId: channel.organizationId,
              externalOrderId: input.event.externalOrderId,
              traceId: input.traceId,
            });
            return { kind: "unknown_order" };
          }
          await deps.cancelOrder({
            organizationId: channel.organizationId,
            orderId: order.id,
            reason: input.event.reason,
            actor: "provider:webhook",
          });
          break;
        }
        case "channel_uninstalled":
          await deps.channels.markUninstalled(
            scope,
            deps.clock.now().toISOString(),
          );
          break;
        case "ignored":
          break;
        default:
          assertNever(input.event);
      }

      await deps.webhookEvents.markProcessed(
        scope,
        claim.id,
        deps.clock.now().toISOString(),
      );

      deps.logger.info("order.webhook.processed", {
        provider: input.provider,
        organizationId: channel.organizationId,
        externalId: input.externalId,
        deliveryId: input.deliveryId,
        topic: input.topic,
        eventKind: input.event.kind,
        traceId: input.traceId,
      });

      return input.event.kind === "ignored"
        ? { kind: "ignored" }
        : { kind: "applied" };
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.webhookEvents.markFailed(
        scope,
        claim.id,
        errorCode,
        deps.clock.now().toISOString(),
      );
      deps.logger.error("order.webhook.failed", {
        provider: input.provider,
        organizationId: channel.organizationId,
        externalId: input.externalId,
        deliveryId: input.deliveryId,
        topic: input.topic,
        error: errorCode,
        traceId: input.traceId,
      });
      throw error;
    }
  };
}
