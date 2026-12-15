import type { WmsEventType } from "@repo/domain";

export interface ClaimWmsEventInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly eventId: string;
  readonly eventType: WmsEventType;
  readonly receivedAt: string;
}

export type ClaimWmsEventResult =
  | { readonly kind: "claimed"; readonly id: string }
  | { readonly kind: "duplicate" };

export interface WmsEventRepository {
  claim(input: ClaimWmsEventInput): Promise<ClaimWmsEventResult>;
  markProcessed(
    organizationId: string,
    id: string,
    at: string,
  ): Promise<void>;
  markFailed(
    organizationId: string,
    id: string,
    error: string,
    at: string,
  ): Promise<void>;
}
