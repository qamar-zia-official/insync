import type { PendingInstallRecord } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { PendingInstallRepository } from "../ports/pending-install.repository.port";

export interface FailPendingInstallDeps {
  readonly pendingInstalls: PendingInstallRepository;
  readonly clock: Clock;
}

export interface FailPendingInstallInput {
  readonly pendingInstallId: string;
  readonly reason: string;
}

export type FailPendingInstallOutcome =
  | { readonly kind: "failed"; readonly install: PendingInstallRecord }
  | { readonly kind: "invalid" };

export type FailPendingInstall = (
  input: FailPendingInstallInput,
) => Promise<FailPendingInstallOutcome>;

/**
 * Records a failed claim or token exchange so the install cannot be replayed
 * and the failure reason is auditable.
 */
export function createFailPendingInstall(
  deps: FailPendingInstallDeps,
): FailPendingInstall {
  return async function failPendingInstall(input) {
    const install = await deps.pendingInstalls.fail({
      pendingInstallId: input.pendingInstallId,
      reason: input.reason,
      at: deps.clock.now().toISOString(),
    });
    return install ? { kind: "failed", install } : { kind: "invalid" };
  };
}
