import { AppError } from "./errors/app-error";

export const PROVIDERS = ["shopify", "tiktok"] as const;

export type ProviderKey = (typeof PROVIDERS)[number];

export function isProviderKey(value: string): value is ProviderKey {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function toProviderKey(value: string): ProviderKey {
  if (!isProviderKey(value)) {
    throw new AppError("validation_failed", {
      context: { provider: value },
    });
  }
  return value;
}

/**
 * Provider-side identity of a channel, independent of the owning organization.
 * Webhooks can only establish this much; the organization is resolved from the
 * channel registry before any order/fulfillment write.
 */

export interface ChannelIdentity {
  readonly provider: ProviderKey;
  readonly externalId: string;
}

export function toChannelIdentity(
  provider: string,
  externalId: string,
): ChannelIdentity {
  return {
    provider: toProviderKey(provider),
    externalId: normalizeExternalId(externalId),
  };
}

/**
 * Tenant-safe scope. A channel is addressed by its organization *and* its
 * provider identity, so a caller can never reach another organization's
 * order or credential by guessing an external id.
 */

export interface ChannelScope extends ChannelIdentity {
  readonly organizationId: string;
}

function normalizeExternalId(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 255) {
    throw new AppError("validation_failed", {
      context: { externalId: value },
    });
  }
  return normalized;
}

export function toChannelScope(
  organizationId: string,
  provider: string,
  externalId: string,
): ChannelScope {
  const normalizedOrganization = organizationId.trim();
  if (normalizedOrganization.length === 0) {
    throw new AppError("validation_failed", {
      context: { organizationId },
    });
  }
  return {
    organizationId: normalizedOrganization,
    provider: toProviderKey(provider),
    externalId: normalizeExternalId(externalId),
  };
}

export function channelScopeKey(scope: ChannelScope): string {
  return `${scope.organizationId}:${scope.provider}:${scope.externalId}`;
}
