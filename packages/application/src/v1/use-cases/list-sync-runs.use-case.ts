import type { ChannelScope, SyncRunRecord } from "@repo/domain";
import type { PageInput } from "../ports/inventory.repository.port";
import type { SyncRunRepository } from "../ports/sync-run.repository.port";

export interface ListSyncRunsDeps {
  readonly syncRuns: SyncRunRepository;
}

export interface ListSyncRunsInput extends PageInput {
  readonly scope: ChannelScope;
}

export interface ListSyncRunsOutcome {
  readonly items: readonly SyncRunRecord[];
  readonly nextOffset: number | null;
}

export type ListSyncRuns = (
  input: ListSyncRunsInput,
) => Promise<ListSyncRunsOutcome>;

export function createListSyncRuns(deps: ListSyncRunsDeps): ListSyncRuns {
  return async function listSyncRuns(input) {
    return deps.syncRuns.list(input.scope, {
      limit: input.limit,
      offset: input.offset,
    });
  };
}
