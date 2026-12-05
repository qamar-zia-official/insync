import type {
  ProviderKey,
  ChannelCredentials,
  ChannelRecord,
  ChannelScope,
  ChannelStatus,
} from "@repo/domain";

export interface UpsertChannelInput {
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly name: string | null;
  readonly status: ChannelStatus;
  readonly installedAt: string;
  readonly uninstalledAt: string | null;
}

/**
 * Channel registry and provider credentials. Reads/writes are scope-first:
 * every operation carries the owning organization, so a channel id or external
 * id alone can never cross a tenant boundary.
 */
export interface ChannelRepository {
  upsert(input: UpsertChannelInput): Promise<ChannelRecord>;
  find(scope: ChannelScope): Promise<ChannelRecord | null>;
  findById(
    organizationId: string,
    channelId: string,
  ): Promise<ChannelRecord | null>;
  findByProviderExternalId(
    provider: ProviderKey,
    externalId: string,
  ): Promise<ChannelRecord | null>;
  listByOrganization(
    organizationId: string,
  ): Promise<readonly ChannelRecord[]>;
  markUninstalled(
    scope: ChannelScope,
    at: string,
  ): Promise<ChannelRecord | null>;
  saveCredentials(
    scope: ChannelScope,
    credentials: ChannelCredentials,
  ): Promise<void>;
  getCredentials(scope: ChannelScope): Promise<ChannelCredentials | null>;
}
