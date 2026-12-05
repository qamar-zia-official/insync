import type { ChannelScope } from "@repo/domain";

export interface ClaimWebhookInput {
  readonly scope: ChannelScope;
  readonly deliveryId: string;
  readonly eventId: string | null;
  readonly topic: string;
  readonly receivedAt: string;
}

export type ClaimWebhookResult =
  | { readonly kind: "claimed"; readonly id: string }
  | { readonly kind: "duplicate" }
  | { readonly kind: "unknown_channel" };

export interface WebhookEventRepository {
  /** Atomic claim: the only reliable duplicate guard is the unique constraint. */
  claim(input: ClaimWebhookInput): Promise<ClaimWebhookResult>;
  markProcessed(scope: ChannelScope, id: string, at: string): Promise<void>;
  markFailed(
    scope: ChannelScope,
    id: string,
    error: string,
    at: string,
  ): Promise<void>;
}
