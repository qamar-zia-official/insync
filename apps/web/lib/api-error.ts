import { ErrorBodySchema, type ErrorBody } from "@repo/contracts";

/**
 * A failure reported by the Hono API (its error envelope) or by the transport
 * itself. `publicMessage` from the API is always user-displayable.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string | null;

  constructor(input: {
    code: string;
    status: number;
    message: string;
    requestId: string | null;
  }) {
    super(input.message);
    this.name = "ApiError";
    this.code = input.code;
    this.status = input.status;
    this.requestId = input.requestId;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

export async function parseErrorBody(
  response: Response,
): Promise<ApiError> {
  let fallbackMessage = "The request failed.";
  try {
    const body: unknown = await response.json();
    const parsed = ErrorBodySchema.safeParse(body);
    if (parsed.success) {
      const error: ErrorBody = parsed.data;
      return new ApiError({
        code: error.code,
        status: response.status,
        message: error.message,
        requestId: error.requestId,
      });
    }
  } catch {
    fallbackMessage = `The request failed with status ${response.status}.`;
  }
  return new ApiError({
    code: "internal",
    status: response.status,
    message: fallbackMessage,
    requestId: null,
  });
}
