import type { ShippingAddressRecord } from "./order";

export interface WarehouseRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly address: ShippingAddressRecord;
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}
