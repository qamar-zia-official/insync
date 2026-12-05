import type { OrganizationRecord } from "@repo/domain";
import { AppError } from "@repo/domain";
import type {
  InsertOrganizationInput,
  OrganizationRepository,
} from "@repo/application/v1";
import { asc, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { organizations } from "../../schema/schema";
import { toOrganizationRecord } from "./mappers";

export function createOrganizationRepository(
  db: Database,
): OrganizationRepository {
  return {
    async create(input: InsertOrganizationInput): Promise<OrganizationRecord> {
      const [row] = await db
        .insert(organizations)
        .values({ name: input.name, slug: input.slug })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "organization.create" },
        });
      }
      return toOrganizationRecord(row);
    },

    async findById(id: string): Promise<OrganizationRecord | null> {
      const [row] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, id))
        .limit(1);
      return row ? toOrganizationRecord(row) : null;
    },

    async findBySlug(slug: string): Promise<OrganizationRecord | null> {
      const [row] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.slug, slug))
        .limit(1);
      return row ? toOrganizationRecord(row) : null;
    },

    async list(): Promise<readonly OrganizationRecord[]> {
      const rows = await db
        .select()
        .from(organizations)
        .orderBy(asc(organizations.name));
      return rows.map(toOrganizationRecord);
    },
  };
}
