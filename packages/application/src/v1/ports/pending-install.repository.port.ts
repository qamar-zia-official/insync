import type { PendingInstallRecord, ProviderKey } from "@repo/domain";

export interface CreatePendingInstallRecordInput {
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly state: string;
  readonly scopes: readonly string[];
  readonly redirectUri: string;
  readonly requestId: string | null;
  readonly userAgent: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface RevokePendingInstallsInput {
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly at: string;
}

export interface ClaimPendingInstallRecordInput {
  readonly provider: ProviderKey;
  readonly state: string;
  readonly externalId?: string;
  readonly callbackHost: string | null;
  readonly providerTimestamp: number | null;
  readonly at: string;
}

export interface CompletePendingInstallRecordInput {
  readonly pendingInstallId: string;
  readonly channelId: string;
  readonly at: string;
}

export interface FailPendingInstallRecordInput {
  readonly pendingInstallId: string;
  readonly reason: string;
  readonly at: string;
}

/**
 * Durable OAuth install lifecycle. `claim` is an atomic update from `pending`
 * to `processing`, so concurrent callbacks cannot both complete one install.
 */
export interface PendingInstallRepository {
  create(
    input: CreatePendingInstallRecordInput,
  ): Promise<PendingInstallRecord>;
  revokePending(input: RevokePendingInstallsInput): Promise<number>;
  claim(input: ClaimPendingInstallRecordInput): Promise<PendingInstallRecord | null>;
  complete(
    input: CompletePendingInstallRecordInput,
  ): Promise<PendingInstallRecord | null>;
  fail(input: FailPendingInstallRecordInput): Promise<PendingInstallRecord | null>;
}
