import "server-only";

import { cookies } from "next/headers";
import {
  ListOrganizationsResponseSchema,
  type Organization,
} from "@repo/contracts";
import { apiGet } from "./api-client";

const ORG_COOKIE = "fulfillment_console_org";

export async function listOrganizations(): Promise<readonly Organization[]> {
  const response = await apiGet(
    "/v1/organizations",
    ListOrganizationsResponseSchema,
  );
  return response.data;
}

export interface CurrentOrganization {
  readonly organizations: readonly Organization[];
  readonly current: Organization | null;
}

/**
 * Resolves the organization the console operates on: the value of the
 * `fulfillment_console_org` cookie when it names a real organization,
 * otherwise the first one. The cookie is set by the org picker's server
 * action and is not a security boundary — the API still authorizes every
 * request.
 */

export async function resolveCurrentOrganization(): Promise<CurrentOrganization> {
  const [organizations, cookieStore] = await Promise.all([
    listOrganizations(),
    cookies(),
  ]);
  const requested = cookieStore.get(ORG_COOKIE)?.value;
  const current =
    (requested
      ? organizations.find((org) => org.id === requested)
      : undefined) ??
    organizations[0] ??
    null;
  return { organizations, current };
}
