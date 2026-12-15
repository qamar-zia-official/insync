import type {
  ExceptionStatus,
  ExceptionType,
  OrderExceptionRecord,
} from "@repo/domain";
import type { Page, PageInput } from "./order.repository.port";

export interface CreateExceptionInput {
  readonly organizationId: string;
  readonly orderId: string | null;
  readonly type: ExceptionType;
  readonly message: string;
  readonly details: Readonly<
    Record<string, string | number | boolean | null>
  >;
  readonly createdAt: string;
}

export interface ListExceptionsQuery extends PageInput {
  readonly status?: ExceptionStatus;
}

export interface ResolveExceptionInput {
  readonly organizationId: string;
  readonly exceptionId: string;
  readonly status: Exclude<ExceptionStatus, "open">;
  readonly note: string | null;
  readonly actor: string;
  readonly at: string;
}

export interface ExceptionRepository {
  create(input: CreateExceptionInput): Promise<OrderExceptionRecord>;
  list(
    organizationId: string,
    query: ListExceptionsQuery,
  ): Promise<Page<OrderExceptionRecord>>;
  resolve(
    input: ResolveExceptionInput,
  ): Promise<OrderExceptionRecord | null>;
}
