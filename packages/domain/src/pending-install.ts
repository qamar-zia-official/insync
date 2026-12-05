import type { ProviderKey } from "./channel";

export const PENDING_INSTALL_STATUSES = [
  "pending",
  "processing",
  "consumed",
  "failed",
  "revoked",
] as const;

export type PendingInstallStatus = (typeof PENDING_INSTALL_STATUSES)[number];

/**
 * Durable proof that an organization started a provider install for a shop.
 * The raw OAuth state is persisted so the callback can match it; short-lived
 * provider authorization codes and HMACs are never stored.
 */
export interface PendingInstallRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly state: string;
  readonly scopes: readonly string[];
  readonly redirectUri: string;
  readonly callbackHost: string | null;
  readonly providerTimestamp: number | null;
  readonly requestId: string | null;
  readonly userAgent: string | null;
  readonly status: PendingInstallStatus;
  readonly expiresAt: string;
  readonly claimedAt: string | null;
  readonly consumedAt: string | null;
  readonly failedAt: string | null;
  readonly revokedAt: string | null;
  readonly failureReason: string | null;
  readonly channelId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
