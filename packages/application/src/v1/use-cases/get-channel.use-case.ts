import type { ChannelRecord } from "@repo/domain";
import type { ChannelRepository } from "../ports/channel.repository.port";

export interface GetChannelDeps {
  readonly channels: ChannelRepository;
}

export interface GetChannelInput {
  readonly organizationId: string;
  readonly channelId: string;
}

export type GetChannelOutcome =
  | { readonly kind: "found"; readonly channel: ChannelRecord }
  | { readonly kind: "not_found" };

export type GetChannel = (
  input: GetChannelInput,
) => Promise<GetChannelOutcome>;

export function createGetChannel(deps: GetChannelDeps): GetChannel {
  return async function getChannel(input) {
    const channel = await deps.channels.findById(
      input.organizationId,
      input.channelId,
    );
    return channel
      ? { kind: "found", channel }
      : { kind: "not_found" };
  };
}
