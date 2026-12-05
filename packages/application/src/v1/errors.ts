import { isAppError } from "@repo/domain";

/**
 * A short, log-safe description of a fault. Never includes the raw provider
 * payload or secrets.
 */
export function describeFault(error: unknown): string {
  if (isAppError(error)) {
    return error.code;
  }
  if (error instanceof Error) {
    return error.message.slice(0, 500);
  }
  return "unknown_error";
}
