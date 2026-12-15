import type {
  ExceptionStatus,
  OrderExceptionRecord,
} from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { Logger } from "../ports/logger.port";

export interface ResolveExceptionDeps {
  readonly exceptions: ExceptionRepository;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ResolveExceptionCommand {
  readonly organizationId: string;
  readonly exceptionId: string;
  readonly status: Exclude<ExceptionStatus, "open">;
  readonly note: string | null;
  readonly actor: string;
}

export type ResolveExceptionOutcome =
  | {
      readonly kind: "resolved";
      readonly exception: OrderExceptionRecord;
    }
  | { readonly kind: "not_found" };

export type ResolveException = (
  input: ResolveExceptionCommand,
) => Promise<ResolveExceptionOutcome>;

export function createResolveException(
  deps: ResolveExceptionDeps,
): ResolveException {
  return async function resolveException(input) {
    const exception = await deps.exceptions.resolve({
      organizationId: input.organizationId,
      exceptionId: input.exceptionId,
      status: input.status,
      note: input.note,
      actor: input.actor,
      at: deps.clock.now().toISOString(),
    });
    if (!exception) return { kind: "not_found" };

    deps.logger.info("order.exception.resolved", {
      organizationId: input.organizationId,
      exceptionId: exception.id,
      orderId: exception.orderId,
      status: exception.status,
    });

    return { kind: "resolved", exception };
  };
}
