/**
 * Organizations own channels. Inventory is always read and written through a
 * channel that belongs to exactly one organization.
 */

export interface OrganizationRecord {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function normalizeOrganizationSlug(value: string): string {
  return value.trim().toLowerCase();
}
