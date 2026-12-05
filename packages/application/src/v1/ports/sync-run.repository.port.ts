import type {
  ChannelScope,
  SyncCounts,
  SyncRunRecord,
  SyncStatus,
  SyncTrigger,
} from "@repo/domain";

export interface StartSyncRunInput {
  readonly scope: ChannelScope;
  readonly trigger: SyncTrigger;
  readonly startedAt: string;
}

export interface FinishSyncRunInput {
  readonly scope: ChannelScope;
  readonly runId: string;
  readonly status: Exclude<SyncStatus, "running">;
  readonly counts: SyncCounts;
  readonly error: string | null;
  readonly finishedAt: string;
}

export interface SyncRunPage {
  readonly items: readonly SyncRunRecord[];
  readonly nextOffset: number | null;
}

export interface SyncRunRepository {
  start(input: StartSyncRunInput): Promise<SyncRunRecord>;
  finish(input: FinishSyncRunInput): Promise<SyncRunRecord>;
  list(
    scope: ChannelScope,
    page: { readonly limit: number; readonly offset: number },
  ): Promise<SyncRunPage>;
  find(scope: ChannelScope, runId: string): Promise<SyncRunRecord | null>;
}
