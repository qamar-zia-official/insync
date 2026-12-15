import type { PendingInstallRecord, ProviderKey } from "@repo/domain";
import { toChannelIdentity } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { PendingInstallRepository } from "../ports/pending-install.repository.port";

export interface ClaimPendingInstallDeps {
  readonly pendingInstalls: PendingInstallRepository;
  readonly clock: Clock;
}

export interface ClaimPendingInstallInput {
  readonly provider: ProviderKey;
  readonly state: string;
  readonly externalId?: string;
  readonly callbackHost: string | null;
  readonly providerTimestamp: number | null;
}

export type ClaimPendingInstallOutcome =
  | { readonly kind: "claimed"; readonly install: PendingInstallRecord }
  | { readonly kind: "invalid" };

export type ClaimPendingInstall = (
  input: ClaimPendingInstallInput,
) => Promise<ClaimPendingInstallOutcome>;

/**
 * Atomically matches the callback state, provider and shop against an
 * unexpired pending install and moves it to `processing`.
 */
export function createClaimPendingInstall(
  deps: ClaimPendingInstallDeps,
): ClaimPendingInstall {
  return async function claimPendingInstall(input) {
    const identity = input.externalId
      ? toChannelIdentity(input.provider, input.externalId)
      : { provider: input.provider };
    const install = await deps.pendingInstalls.claim({
      ...identity,
      state: input.state,
      callbackHost: input.callbackHost,
      providerTimestamp: input.providerTimestamp,
      at: deps.clock.now().toISOString(),
    });
    return install ? { kind: "claimed", install } : { kind: "invalid" };
  };
}
