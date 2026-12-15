import { AppError } from "@repo/domain";
import type {
  CreateWarehouseInput,
  WarehouseRepository,
} from "@repo/application/v1";
import { eq } from "drizzle-orm";
import type { Database } from "../../client";
import { warehouses } from "../../schema/schema";
import { toWarehouseRecord } from "./mappers";

export function createWarehouseRepository(
  db: Database,
): WarehouseRepository {
  return {
    async create(input: CreateWarehouseInput) {
      const now = new Date();
      const [row] = await db
        .insert(warehouses)
        .values({
          organizationId: input.organizationId,
          name: input.name,
          address: input.address,
          active: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "warehouse.create" },
        });
      }
      return toWarehouseRecord(row);
    },

    async list(organizationId: string) {
      const rows = await db
        .select()
        .from(warehouses)
        .where(eq(warehouses.organizationId, organizationId));
      return rows.map(toWarehouseRecord);
    },

    async findById(organizationId: string, warehouseId: string) {
      const [row] = await db
        .select()
        .from(warehouses)
        .where(eq(warehouses.id, warehouseId))
        .limit(1);
      if (!row || row.organizationId !== organizationId) return null;
      return toWarehouseRecord(row);
    },
  };
}
