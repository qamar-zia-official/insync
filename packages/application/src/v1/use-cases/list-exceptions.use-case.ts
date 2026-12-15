import type { OrderExceptionRecord } from "@repo/domain";
import type {
  ExceptionRepository,
  ListExceptionsQuery,
} from "../ports/exception.repository.port";

export interface ListExceptionsDeps {
  readonly exceptions: ExceptionRepository;
}

export interface ListExceptionsInput extends ListExceptionsQuery {
  readonly organizationId: string;
}

export interface ListExceptionsOutcome {
  readonly items: readonly OrderExceptionRecord[];
  readonly nextOffset: number | null;
}

export type ListExceptions = (
  input: ListExceptionsInput,
) => Promise<ListExceptionsOutcome>;

export function createListExceptions(
  deps: ListExceptionsDeps,
): ListExceptions {
  return async function listExceptions(input) {
    return deps.exceptions.list(input.organizationId, {
      limit: input.limit,
      offset: input.offset,
      ...(input.status ? { status: input.status } : {}),
    });
  };
}
