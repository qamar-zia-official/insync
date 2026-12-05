import type { ChannelRecord } from "@repo/domain";
import type { ChannelRepository } from "../ports/channel.repository.port";

export interface ListChannelsDeps {
  readonly channels: ChannelRepository;
}

export type ListChannels = (
  organizationId: string,
) => Promise<readonly ChannelRecord[]>;

export function createListChannels(
  deps: ListChannelsDeps,
): ListChannels {
  return async function listChannels(organizationId) {
    return deps.channels.listByOrganization(organizationId);
  };
}
