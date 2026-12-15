import type { ShippingAddressRecord, WarehouseRecord } from "@repo/domain";

export interface CreateWarehouseInput {
  readonly organizationId: string;
  readonly name: string;
  readonly address: ShippingAddressRecord;
}

export interface WarehouseRepository {
  create(input: CreateWarehouseInput): Promise<WarehouseRecord>;
  list(
    organizationId: string,
  ): Promise<readonly WarehouseRecord[]>;
  findById(
    organizationId: string,
    warehouseId: string,
  ): Promise<WarehouseRecord | null>;
}
