import type { OrganizationRecord } from "@repo/domain";
import type { OrganizationRepository } from "../ports/organization.repository.port";

export interface ListOrganizationsDeps {
  readonly organizations: OrganizationRepository;
}

export type ListOrganizations = () => Promise<
  readonly OrganizationRecord[]
>;

export function createListOrganizations(
  deps: ListOrganizationsDeps,
): ListOrganizations {
  return async function listOrganizations() {
    return deps.organizations.list();
  };
}
