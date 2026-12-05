import type { OrganizationRecord } from "@repo/domain";
import { normalizeOrganizationSlug } from "@repo/domain";
import type { Logger } from "../ports/logger.port";
import type { OrganizationRepository } from "../ports/organization.repository.port";

export interface CreateOrganizationDeps {
  readonly organizations: OrganizationRepository;
  readonly logger: Logger;
}

export interface CreateOrganizationInput {
  readonly name: string;
  readonly slug: string;
}

export type CreateOrganizationOutcome =
  | { readonly kind: "created"; readonly organization: OrganizationRecord }
  | { readonly kind: "slug_taken" };

export type CreateOrganization = (
  input: CreateOrganizationInput,
) => Promise<CreateOrganizationOutcome>;

export function createCreateOrganization(
  deps: CreateOrganizationDeps,
): CreateOrganization {
  return async function createOrganization(input) {
    const slug = normalizeOrganizationSlug(input.slug);
    const existing = await deps.organizations.findBySlug(slug);
    if (existing) {
      return { kind: "slug_taken" };
    }

    const organization = await deps.organizations.create({
      name: input.name.trim(),
      slug,
    });

    deps.logger.info("organization.created", {
      organizationId: organization.id,
      slug: organization.slug,
    });

    return { kind: "created", organization };
  };
}
