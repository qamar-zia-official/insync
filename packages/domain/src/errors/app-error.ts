export const APP_ERROR_CODES = [
  "validation_failed",
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "unsupported",
  "rate_limited",
  "dependency_failed",
  "dependency_timeout",
  "uncertain_outcome",
  "internal",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

const RETRYABLE: Record<AppErrorCode, boolean> = {
  validation_failed: false,
  unauthenticated: false,
  forbidden: false,
  not_found: false,
  conflict: false,
  unsupported: false,
  rate_limited: true,
  dependency_failed: true,
  dependency_timeout: true,
  uncertain_outcome: true,
  internal: true,
};

const SAFE_MESSAGES: Record<AppErrorCode, string> = {
  validation_failed: "The request is invalid.",
  unauthenticated: "Authentication is required.",
  forbidden: "You are not allowed to perform this action.",
  not_found: "The requested resource was not found.",
  conflict: "The resource is in a conflicting state.",
  unsupported: "This operation is not supported.",
  rate_limited: "Too many requests. Try again later.",
  dependency_failed: "An upstream dependency failed.",
  dependency_timeout: "An upstream dependency timed out.",
  uncertain_outcome: "The outcome of the operation is uncertain.",
  internal: "An unexpected error occurred.",
};

export interface AppErrorOptions {
  readonly cause?: unknown;
  readonly context?: Readonly<Record<string, unknown>>;
}

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly context: Readonly<Record<string, unknown>>;

  constructor(code: AppErrorCode, options: AppErrorOptions = {}) {
    super(SAFE_MESSAGES[code], { cause: options.cause });
    this.name = "AppError";
    this.cause = options.cause;
    this.code = code;
    this.retryable = RETRYABLE[code];
    this.context = options.context ?? {};
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
