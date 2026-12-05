import type { ChannelScope, ProviderKey } from "@repo/domain";
import { assertNever } from "@repo/domain";
import { describeFault } from "../errors";
import type { ChannelRepository } from "../ports/channel.repository.port";
import type { Clock } from "../ports/clock.port";
import type { InventoryRepository } from "../ports/inventory.repository.port";
import type {
  InventoryWebhookEvent,
} from "../ports/inventory-webhook.port";
import type { Logger } from "../ports/logger.port";
import type { WebhookEventRepository } from "../ports/webhook-event.repository.port";

export interface ApplyInventoryWebhookDeps {
  readonly inventory: InventoryRepository;
  readonly channels: ChannelRepository;
  readonly webhookEvents: WebhookEventRepository;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ApplyInventoryWebhookInput {
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly deliveryId: string;
  readonly eventId: string | null;
  readonly topic: string;
  readonly event: InventoryWebhookEvent;
  readonly traceId: string;
}

export type ApplyInventoryWebhookOutcome =
  | { readonly kind: "applied" }
  | { readonly kind: "duplicate" }
  | { readonly kind: "ignored" }
  | { readonly kind: "unknown_channel" };

export type ApplyInventoryWebhook = (
  input: ApplyInventoryWebhookInput,
) => Promise<ApplyInventoryWebhookOutcome>;

/**
 * Idempotent application of a provider inventory event.
 *
 * The provider proves the remote identity; the channel registry supplies the
 * owning organization. The claim is committed before the work, so a crash
 * leaves evidence. The unique constraint on `(channel_id, delivery_id)` — not a
 * pre-read — is what makes concurrent duplicate deliveries safe.
 */
export function createApplyInventoryWebhook(
  deps: ApplyInventoryWebhookDeps,
): ApplyInventoryWebhook {
  return async function applyInventoryWebhook(input) {
    const channel = await deps.channels.findByProviderExternalId(
      input.provider,
      input.externalId,
    );
    if (!channel) {
      deps.logger.warn("inventory.webhook.unknown_channel", {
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
      deps.logger.warn("inventory.webhook.unknown_channel", {
        provider: scope.provider,
        organizationId: scope.organizationId,
        externalId: scope.externalId,
        deliveryId: input.deliveryId,
        traceId: input.traceId,
      });
      return { kind: "unknown_channel" };
    }

    if (claim.kind === "duplicate") {
      deps.logger.info("inventory.webhook.duplicate", {
        provider: scope.provider,
        organizationId: scope.organizationId,
        externalId: scope.externalId,
        deliveryId: input.deliveryId,
        traceId: input.traceId,
      });
      return { kind: "duplicate" };
    }

    try {
      switch (input.event.kind) {
        case "inventory_level_updated":
          await deps.inventory.applyLevel({
            scope,
            inventoryItemExternalId: input.event.inventoryItemExternalId,
            locationExternalId: input.event.locationExternalId,
            available: input.event.available,
            providerUpdatedAt: input.event.updatedAt,
            source: "webhook",
            reason: "correction",
            actor: "provider:webhook",
          });
          break;
        case "inventory_item_updated":
          await deps.inventory.updateVariantByInventoryItem(
            scope,
            input.event.inventoryItemExternalId,
            { sku: input.event.sku, tracked: input.event.tracked },
          );
          break;
        case "product_upserted":
          await deps.inventory.upsertProduct(scope, input.event.product);
          break;
        case "product_deleted":
          await deps.inventory.deleteProduct(
            scope,
            input.event.productExternalId,
          );
          break;
        case "location_upserted":
          await deps.inventory.upsertLocation(scope, input.event.location);
          break;
        case "location_deleted":
          await deps.inventory.deleteLocation(
            scope,
            input.event.locationExternalId,
          );
          break;
        case "level_disconnected":
          await deps.inventory.deleteLevel(
            scope,
            input.event.inventoryItemExternalId,
            input.event.locationExternalId,
          );
          break;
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

      deps.logger.info("inventory.webhook.processed", {
        provider: scope.provider,
        organizationId: scope.organizationId,
        externalId: scope.externalId,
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
      deps.logger.error("inventory.webhook.failed", {
        provider: scope.provider,
        organizationId: scope.organizationId,
        externalId: scope.externalId,
        deliveryId: input.deliveryId,
        topic: input.topic,
        error: errorCode,
        traceId: input.traceId,
      });
      throw error;
    }
  };
}
