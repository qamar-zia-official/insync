import type { ShippingAddressRecord } from "@repo/domain";

export interface DistanceInput {
  readonly origin: ShippingAddressRecord;
  readonly destination: ShippingAddressRecord;
}

export interface DistanceService {
  /**
   * Driving distance in kilometres between two addresses. Implementations
   * may throw `AppError` for transport or resolution failures; callers treat
   * an unreachable distance as "no distance information".
   */
  distance(input: DistanceInput): Promise<{ readonly km: number }>;
}
