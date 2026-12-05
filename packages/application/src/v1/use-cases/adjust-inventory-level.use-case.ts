import type {
  InventoryAdjustmentReason,
  InventoryChangeSource,
  InventoryLevelRecord,
  ChannelScope,
} from "@repo/domain";
import type { ChannelRepository } from "../ports/channel.repository.port";
import type { Clock } from "../ports/clock.port";
import type {
  InventorySourceRegistry,
} from "../ports/inventory-source.port";
import type { InventoryRepository } from "../ports/inventory.repository.port";
import type { Logger } from "../ports/logger.port";

export interface AdjustInventoryLevelDeps {
  readonly inventory: InventoryRepository;
  readonly channels: ChannelRepository;
  readonly sources: InventorySourceRegistry;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface AdjustInventoryLevelInput {
  readonly scope: ChannelScope;
  readonly levelId: string;
  readonly available: number;
  readonly reason: InventoryAdjustmentReason;
  readonly source: InventoryChangeSource;
  readonly note: string | null;
  readonly applyToProvider: boolean;
  readonly actor: string;
}

export type AdjustInventoryLevelOutcome =
  | {
      readonly kind: "updated";
      readonly previous: InventoryLevelRecord;
      readonly level: InventoryLevelRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "channel_inactive"; readonly status: string };

export type AdjustInventoryLevel = (
  input: AdjustInventoryLevelInput,
) => Promise<AdjustInventoryLevelOutcome>;

/**
 * Sets an absolute available quantity for one level. When `applyToProvider` is
 * set the provider is updated first: if the provider write fails, the local
 * projection is left untouched so the two do not silently diverge.
 */
export function createAdjustInventoryLevel(
  deps: AdjustInventoryLevelDeps,
): AdjustInventoryLevel {
  return async function adjustInventoryLevel(input) {
    const existing = await deps.inventory.findLevel(input.scope, input.levelId);
    if (!existing) {
      return { kind: "not_found" };
    }

    if (input.applyToProvider) {
      const channel = await deps.channels.find(input.scope);
      if (!channel) {
        return { kind: "not_found" };
      }
      if (channel.status !== "active") {
        return { kind: "channel_inactive", status: channel.status };
      }
      const source = deps.sources.get(input.scope.provider);
      await source.setAvailableLevel({
        scope: input.scope,
        inventoryItemExternalId: existing.inventoryItemExternalId,
        locationExternalId: existing.locationExternalId,
        available: input.available,
      });
    }

    const updated = await deps.inventory.updateLevel({
      scope: input.scope,
      levelId: input.levelId,
      available: input.available,
      reason: input.reason,
      source: input.source,
      actor: input.actor,
      note: input.note,
    });

    if (!updated) {
      return { kind: "not_found" };
    }

    deps.logger.info("inventory.level.adjusted", {
      provider: input.scope.provider,
      organizationId: input.scope.organizationId,
      externalId: input.scope.externalId,
      levelId: input.levelId,
      previousAvailable: updated.previous.available,
      available: updated.level.available,
      reason: input.reason,
      source: input.source,
      applyToProvider: input.applyToProvider,
      actor: input.actor,
      at: deps.clock.now().toISOString(),
    });

    return {
      kind: "updated",
      previous: updated.previous,
      level: updated.level,
    };
  };
}
