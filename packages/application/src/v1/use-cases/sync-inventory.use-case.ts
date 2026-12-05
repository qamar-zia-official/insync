import type {
  ChannelScope,
  SyncCounts,
  SyncRunRecord,
  SyncTrigger,
} from "@repo/domain";
import { EMPTY_SYNC_COUNTS } from "@repo/domain";
import { describeFault } from "../errors";
import type { ChannelRepository } from "../ports/channel.repository.port";
import type { Clock } from "../ports/clock.port";
import type { InventorySourceRegistry } from "../ports/inventory-source.port";
import type { InventoryRepository } from "../ports/inventory.repository.port";
import type { Logger } from "../ports/logger.port";
import type { SyncRunRepository } from "../ports/sync-run.repository.port";

export interface SyncInventoryDeps {
  readonly channels: ChannelRepository;
  readonly syncRuns: SyncRunRepository;
  readonly inventory: InventoryRepository;
  readonly sources: InventorySourceRegistry;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface SyncInventoryInput {
  readonly scope: ChannelScope;
  readonly trigger: SyncTrigger;
  readonly actor: string;
}

export type SyncInventoryOutcome =
  | {
      readonly kind: "synced";
      readonly run: SyncRunRecord;
      readonly counts: SyncCounts;
    }
  | { readonly kind: "channel_not_found" }
  | { readonly kind: "channel_inactive"; readonly status: string };

export type SyncInventory = (
  input: SyncInventoryInput,
) => Promise<SyncInventoryOutcome>;

/**
 * Pulls the full inventory snapshot from the channel's provider and replaces
 * the local projection. A failed pull is recorded as evidence, then re-thrown
 * so the caller can retry.
 */
export function createSyncInventory(deps: SyncInventoryDeps): SyncInventory {
  return async function syncInventory(input) {
    const channel = await deps.channels.find(input.scope);
    if (!channel) {
      return { kind: "channel_not_found" };
    }

    if (channel.status !== "active") {
      return { kind: "channel_inactive", status: channel.status };
    }

    const startedAt = deps.clock.now().toISOString();
    const run = await deps.syncRuns.start({
      scope: input.scope,
      trigger: input.trigger,
      startedAt,
    });

    deps.logger.info("inventory.sync.started", {
      provider: input.scope.provider,
      organizationId: input.scope.organizationId,
      externalId: input.scope.externalId,
      runId: run.id,
      trigger: input.trigger,
      actor: input.actor,
    });

    try {
      const source = deps.sources.get(input.scope.provider);
      const snapshot = await source.fetchSnapshot({ scope: input.scope });
      const counts = await deps.inventory.replaceSnapshot({
        scope: input.scope,
        syncRunId: run.id,
        snapshot,
      });

      const finished = await deps.syncRuns.finish({
        scope: input.scope,
        runId: run.id,
        status: "succeeded",
        counts,
        error: null,
        finishedAt: deps.clock.now().toISOString(),
      });

      deps.logger.info("inventory.sync.succeeded", {
        provider: input.scope.provider,
        organizationId: input.scope.organizationId,
        externalId: input.scope.externalId,
        runId: run.id,
        ...counts,
      });

      return { kind: "synced", run: finished, counts };
    } catch (error) {
      const errorCode = describeFault(error);
      await deps.syncRuns.finish({
        scope: input.scope,
        runId: run.id,
        status: "failed",
        counts: EMPTY_SYNC_COUNTS,
        error: errorCode,
        finishedAt: deps.clock.now().toISOString(),
      });
      deps.logger.error("inventory.sync.failed", {
        provider: input.scope.provider,
        organizationId: input.scope.organizationId,
        externalId: input.scope.externalId,
        runId: run.id,
        error: errorCode,
      });
      throw error;
    }
  };
}
