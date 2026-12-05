import type { OrganizationRecord } from "@repo/domain";

export interface InsertOrganizationInput {
  readonly name: string;
  readonly slug: string;
}

export interface OrganizationRepository {
  create(input: InsertOrganizationInput): Promise<OrganizationRecord>;
  findById(id: string): Promise<OrganizationRecord | null>;
  findBySlug(slug: string): Promise<OrganizationRecord | null>;
  list(): Promise<readonly OrganizationRecord[]>;
}
