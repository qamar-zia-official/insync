import type { PendingInstallRecord, ProviderKey } from "@repo/domain";
import { toChannelIdentity } from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { Logger } from "../ports/logger.port";
import type { OrganizationRepository } from "../ports/organization.repository.port";
import type { PendingInstallRepository } from "../ports/pending-install.repository.port";

const PENDING_INSTALL_TTL_MS = 10 * 60 * 1000;

export interface CreatePendingInstallDeps {
  readonly organizations: OrganizationRepository;
  readonly pendingInstalls: PendingInstallRepository;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface CreatePendingInstallInput {
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly state: string;
  readonly scopes: readonly string[];
  readonly redirectUri: string;
  readonly requestId: string | null;
  readonly userAgent: string | null;
}

export type CreatePendingInstallOutcome =
  | { readonly kind: "created"; readonly install: PendingInstallRecord }
  | { readonly kind: "organization_not_found" };

export type CreatePendingInstall = (
  input: CreatePendingInstallInput,
) => Promise<CreatePendingInstallOutcome>;

/**
 * Starts an install from the dashboard. Any older pending install for the same
 * organization and shop is revoked first, so only the newest state can complete.
 */
export function createCreatePendingInstall(
  deps: CreatePendingInstallDeps,
): CreatePendingInstall {
  return async function createPendingInstall(input) {
    const organization = await deps.organizations.findById(
      input.organizationId,
    );
    if (!organization) {
      return { kind: "organization_not_found" };
    }

    const identity = toChannelIdentity(input.provider, input.externalId);
    const now = deps.clock.now();
    const at = now.toISOString();

    await deps.pendingInstalls.revokePending({
      organizationId: organization.id,
      ...identity,
      at,
    });

    const install = await deps.pendingInstalls.create({
      organizationId: organization.id,
      ...identity,
      state: input.state,
      scopes: input.scopes,
      redirectUri: input.redirectUri,
      requestId: input.requestId,
      userAgent: input.userAgent,
      createdAt: at,
      expiresAt: new Date(now.getTime() + PENDING_INSTALL_TTL_MS).toISOString(),
    });

    deps.logger.info("pending_install.created", {
      pendingInstallId: install.id,
      organizationId: install.organizationId,
      provider: install.provider,
      externalId: install.externalId,
    });

    return { kind: "created", install };
  };
}
