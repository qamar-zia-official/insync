import { assertNever } from "./assert-never";

/** Lifecycle of one inventory synchronisation attempt. */
export const SYNC_STATUSES = ["running", "succeeded", "failed"] as const;

export type SyncStatus = (typeof SYNC_STATUSES)[number];

/** What kicked off a sync run. */
export const SYNC_TRIGGERS = ["manual", "scheduled", "webhook", "install"] as const;

export type SyncTrigger = (typeof SYNC_TRIGGERS)[number];

export interface SyncCounts {
  readonly products: number;
  readonly variants: number;
  readonly locations: number;
  readonly levels: number;
}

export const EMPTY_SYNC_COUNTS: SyncCounts = {
  products: 0,
  variants: 0,
  locations: 0,
  levels: 0,
};

export interface SyncRunRecord {
  readonly id: string;
  readonly channelId: string;
  readonly provider: string;
  readonly trigger: SyncTrigger;
  readonly status: SyncStatus;
  readonly counts: SyncCounts;
  readonly error: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

/**
 * A run starts running and may only finish once. There is no "retry" state:
 * a failed run is evidence; a retry is a new run.
 */
export const SYNC_TRANSITIONS: Record<SyncStatus, readonly SyncStatus[]> = {
  running: ["succeeded", "failed"],
  succeeded: [],
  failed: [],
};

export function canTransitionSync(from: SyncStatus, to: SyncStatus): boolean {
  return SYNC_TRANSITIONS[from].includes(to);
}

export function assertSyncTransition(from: SyncStatus, to: SyncStatus): void {
  if (!canTransitionSync(from, to)) {
    throw new Error(`Illegal inventory sync transition: ${from} -> ${to}`);
  }
}

export function describeSyncStatus(status: SyncStatus): string {
  switch (status) {
    case "running":
      return "A synchronisation is in progress.";
    case "succeeded":
      return "The last synchronisation succeeded.";
    case "failed":
      return "The last synchronisation failed.";
    default:
      return assertNever(status);
  }
}
