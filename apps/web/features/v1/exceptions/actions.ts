"use server";

import { revalidatePath } from "next/cache";
import { isApiError } from "../../../lib/api-error";
import { errorState, successState, type ActionState } from "../../../lib/action-state";
import { resolveException } from "./api/exceptions.server";

function messageFor(error: unknown): string {
  if (isApiError(error)) {
    return `${error.message} (${error.code}${error.requestId ? `, id ${error.requestId}` : ""})`;
  }
  return error instanceof Error && error.message.length > 0
    ? error.message
    : "Something went wrong.";
}

export async function resolveExceptionAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const exceptionId = String(formData.get("exceptionId") ?? "");
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("note") ?? "");

  if (!organizationId || !exceptionId || (status !== "resolved" && status !== "dismissed")) {
    return errorState(new Error("Missing exception details."));
  }

  try {
    const outcome = await resolveException(exceptionId, {
      organizationId,
      status,
      ...(note ? { note } : {}),
    });
    revalidatePath("/exceptions");
    revalidatePath("/orders");
    return successState(
      `Exception ${outcome.data.status} by ${outcome.data.resolvedBy ?? "operator"}.`,
    );
  } catch (error) {
    return errorState(messageFor(error));
  }
}
