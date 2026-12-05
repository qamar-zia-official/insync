import type {
  ChannelCredentials,
  ChannelRecord,
  ProviderKey,
} from "@repo/domain";
import type { ChannelRepository } from "../ports/channel.repository.port";
import type { Logger } from "../ports/logger.port";

export interface ConnectChannelDeps {
  readonly channels: ChannelRepository;
  readonly logger: Logger;
}

export interface ConnectChannelInput {
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly name: string | null;
  readonly credentials: ChannelCredentials;
  readonly at: string;
}

export type ConnectChannelOutcome = {
  readonly kind: "connected";
  readonly channel: ChannelRecord;
};

export type ConnectChannel = (
  input: ConnectChannelInput,
) => Promise<ConnectChannelOutcome>;

/**
 * Records an installed channel and its provider credentials under an
 * organization. Called by the OAuth callback after the provider has proven the
 * installation.
 */
export function createConnectChannel(
  deps: ConnectChannelDeps,
): ConnectChannel {
  return async function connectChannel(input) {
    const channel = await deps.channels.upsert({
      organizationId: input.organizationId,
      provider: input.provider,
      externalId: input.externalId,
      name: input.name,
      status: "active",
      installedAt: input.at,
      uninstalledAt: null,
    });
    await deps.channels.saveCredentials(
      {
        organizationId: input.organizationId,
        provider: input.provider,
        externalId: input.externalId,
      },
      input.credentials,
    );

    deps.logger.info("channel.connected", {
      organizationId: input.organizationId,
      provider: input.provider,
      externalId: input.externalId,
    });

    return { kind: "connected", channel };
  };
}
