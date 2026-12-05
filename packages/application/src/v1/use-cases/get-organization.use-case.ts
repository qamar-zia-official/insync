import type { OrganizationRecord } from "@repo/domain";
import type { OrganizationRepository } from "../ports/organization.repository.port";

export interface GetOrganizationDeps {
  readonly organizations: OrganizationRepository;
}

export type GetOrganizationOutcome =
  | { readonly kind: "found"; readonly organization: OrganizationRecord }
  | { readonly kind: "not_found" };

export type GetOrganization = (
  organizationId: string,
) => Promise<GetOrganizationOutcome>;

export function createGetOrganization(
  deps: GetOrganizationDeps,
): GetOrganization {
  return async function getOrganization(organizationId) {
    const organization = await deps.organizations.findById(organizationId);
    return organization
      ? { kind: "found", organization }
      : { kind: "not_found" };
  };
}
