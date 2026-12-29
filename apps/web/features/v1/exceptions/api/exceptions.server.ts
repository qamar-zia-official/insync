import "server-only";

import {
  ListExceptionsResponseSchema,
  ResolveExceptionResponseSchema,
  type ExceptionListQuery,
  type ResolveExceptionRequest,
} from "@repo/contracts";
import { apiGet, apiPost } from "../../../../lib/api-client";

export function listExceptions(query: ExceptionListQuery) {
  return apiGet("/v1/exceptions", ListExceptionsResponseSchema, {
    organizationId: query.organizationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
    ...(query.offset !== undefined ? { offset: String(query.offset) } : {}),
  });
}

export function resolveException(
  exceptionId: string,
  input: ResolveExceptionRequest,
) {
  return apiPost(
    `/v1/exceptions/${exceptionId}/resolve`,
    input,
    ResolveExceptionResponseSchema,
  );
}
