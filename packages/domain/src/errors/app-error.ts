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

/**
 * Per-value cap so a huge provider payload pasted into `context` cannot
 * produce an unbounded error message.
 */
const MAX_CONTEXT_VALUE_LENGTH = 300;

/**
 * Whole-message cap; the detail (code, context, cause chain) is truncated
 * after this point.
 */
const MAX_MESSAGE_LENGTH = 2_000;

function formatValue(value: unknown): string {
  if (typeof value === "string") {
    return truncate(JSON.stringify(value));
  }
  if (value === null || typeof value !== "object") {
    return String(value);
  }
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : truncate(json);
  } catch {
    return String(value);
  }
}

function truncate(text: string): string {
  if (text.length <= MAX_CONTEXT_VALUE_LENGTH) return text;
  return `${text.slice(0, MAX_CONTEXT_VALUE_LENGTH)}…`;
}

/**
 * Deterministic `key=value` rendering of the context, sorted by key so the
 * same error always prints identically.
 */
function formatContext(context: Readonly<Record<string, unknown>>): string {
  return Object.keys(context)
    .filter((key) => context[key] !== undefined)
    .sort()
    .map((key) => `${key}=${formatValue(context[key])}`)
    .join(" ");
}

/**
 * First meaningful line of a non-AppError cause (raw Errors carry their own
 * stack; the detail message only needs to point at it).
 */
function describeForeignCause(cause: unknown): string {
  if (cause instanceof Error) {
    const header = cause.message.length > 0 ? cause.message : cause.name;
    return `${cause.name}: ${header}`;
  }
  return String(cause);
}

function describeCause(cause: unknown): string {
  if (cause === undefined || cause === null) return "";
  if (cause instanceof AppError) {
    // An AppError's message already carries its own full detail chain.
    return ` <- causedBy ${cause.code}: ${cause.message}`;
  }
  return ` <- causedBy ${describeForeignCause(cause)}`;
}

function buildDetailMessage(
  code: AppErrorCode,
  context: Readonly<Record<string, unknown>>,
  cause: unknown,
): string {
  const parts = [
    `code=${code}`,
    `retryable=${RETRYABLE[code]}`,
    formatContext(context),
  ].filter((part) => part.length > 0);
  const detail = `${SAFE_MESSAGES[code]} [${parts.join(" ")}]${describeCause(cause)}`;
  if (detail.length <= MAX_MESSAGE_LENGTH) return detail;
  return `${detail.slice(0, MAX_MESSAGE_LENGTH)}…`;
}

/**
 * Structured error carrying a stable code, a retryability flag and inspection
 * context. The printed form (`message`, stack traces, `toString()`,
 * `JSON.stringify()`) always includes the code, context and cause chain so
 * faults can be diagnosed from logs alone. The client-facing envelope uses
 * `publicMessage`, which stays generic; internal details never reach API
 * responses through it.
 */

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly context: Readonly<Record<string, unknown>>;

  constructor(code: AppErrorCode, options: AppErrorOptions = {}) {
    super(buildDetailMessage(code, options.context ?? {}, options.cause), {
      cause: options.cause,
    });
    this.name = "AppError";
    this.code = code;
    this.retryable = RETRYABLE[code];
    this.context = options.context ?? {};
  }

  /**
   * Generic, client-safe message with no internal details. This is what the
   * API error envelope and any user-facing surface should print.
   */

  get publicMessage(): string {
    return SAFE_MESSAGES[this.code];
  }

  override toString(): string {
    return `AppError: ${this.message}`;
  }

  toJSON(): {
    name: string;
    code: AppErrorCode;
    message: string;
    publicMessage: string;
    retryable: boolean;
    context: Readonly<Record<string, unknown>>;
  } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      publicMessage: this.publicMessage,
      retryable: this.retryable,
      context: this.context,
    };
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

throw new AppError("conflict", {
  cause: "Something",
  context: {
    contenxt: "Contains something",
  },
});
