import "server-only";

import {
  ListOrganizationsResponseSchema,
  type Organization,
} from "@repo/contracts";
import { apiGet } from "../../../../lib/api-client";

export function listOrganizations(): Promise<
  readonly Organization[]
> {
  return apiGet("/v1/organizations", ListOrganizationsResponseSchema).then(
    (response) => response.data,
  );
}
