import type { PendingInstallRecord } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { PendingInstallRepository } from "../ports/pending-install.repository.port";

export interface CompletePendingInstallDeps {
  readonly pendingInstalls: PendingInstallRepository;
  readonly clock: Clock;
}

export interface CompletePendingInstallInput {
  readonly pendingInstallId: string;
  readonly channelId: string;
}

export type CompletePendingInstallOutcome =
  | { readonly kind: "completed"; readonly install: PendingInstallRecord }
  | { readonly kind: "invalid" };

export type CompletePendingInstall = (
  input: CompletePendingInstallInput,
) => Promise<CompletePendingInstallOutcome>;

/**
 * Marks a claimed install consumed and links it to the channel that was
 * connected. Only a `processing` row can complete.
 */
export function createCompletePendingInstall(
  deps: CompletePendingInstallDeps,
): CompletePendingInstall {
  return async function completePendingInstall(input) {
    const install = await deps.pendingInstalls.complete({
      ...input,
      at: deps.clock.now().toISOString(),
    });
    return install ? { kind: "completed", install } : { kind: "invalid" };
  };
}
