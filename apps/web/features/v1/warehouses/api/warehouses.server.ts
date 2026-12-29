import "server-only";

import {
  CreateWarehouseResponseSchema,
  ListWarehousesResponseSchema,
  type CreateWarehouseRequest,
} from "@repo/contracts";
import { apiGet, apiPost } from "../../../../lib/api-client";

export function listWarehouses(organizationId: string) {
  return apiGet(
    `/v1/organizations/${organizationId}/warehouses`,
    ListWarehousesResponseSchema,
  );
}

export function createWarehouse(
  organizationId: string,
  input: CreateWarehouseRequest,
) {
  return apiPost(
    `/v1/organizations/${organizationId}/warehouses`,
    input,
    CreateWarehouseResponseSchema,
  );
}
