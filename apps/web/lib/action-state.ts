export type ActionState =
  | { readonly status: "idle" }
  | { readonly status: "success"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

export const IDLE_ACTION_STATE: ActionState = { status: "idle" };

export function successState(message: string): ActionState {
  return { status: "success", message };
}

export function errorState(error: unknown): ActionState {
  const message =
    error instanceof Error && error.message.length > 0
      ? error.message
      : "Something went wrong.";
  return { status: "error", message };
}
