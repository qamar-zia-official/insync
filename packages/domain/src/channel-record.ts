import { AppError } from "./errors/app-error";
import type { ProviderKey } from "./channel";

export const CHANNEL_STATUSES = ["active", "uninstalled"] as const;

export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export function toChannelStatus(value: string): ChannelStatus {
  if (!(CHANNEL_STATUSES as readonly string[]).includes(value)) {
    throw new AppError("validation_failed", { context: { status: value } });
  }
  return value as ChannelStatus;
}

export interface ChannelRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly provider: ProviderKey;
  readonly externalId: string;
  readonly name: string | null;
  readonly status: ChannelStatus;
  readonly installedAt: string;
  readonly uninstalledAt: string | null;
}

export interface ChannelCredentials {
  readonly accessToken: string;
  readonly scope: string;
  readonly refreshToken: string | null;
  readonly expiresAt: string | null;
}
