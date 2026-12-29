"use client";

import { useActionState } from "react";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";
import {
  IDLE_ACTION_STATE,
  type ActionState,
} from "../../../../lib/action-state";

export interface OrderActionProps {
  readonly organizationId: string;
  readonly orderId: string;
  readonly action: (
    previous: ActionState,
    formData: FormData,
  ) => Promise<ActionState>;
  readonly label: string;
  readonly tone: "primary" | "danger";
  readonly needsReason?: boolean;
}

export function OrderActionButton({
  organizationId,
  orderId,
  action,
  label,
  tone,
  needsReason = false,
}: OrderActionProps) {
  const [state, formAction, pending] = useActionState(action, IDLE_ACTION_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="orderId" value={orderId} />
      <div className="flex items-center gap-2">
        {needsReason ? (
          <Input
            className="w-44"
            name="reason"
            placeholder="Reason (optional)"
          />
        ) : null}
        <Button
          disabled={pending}
          size={needsReason ? "default" : "sm"}
          type="submit"
          variant={tone === "danger" ? "destructive" : "secondary"}
        >
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Working…" : label}
        </Button>
      </div>
      {state.status !== "idle" ? (
        <p
          className={cn(
            "text-xs",
            state.status === "error"
              ? "text-destructive"
              : "text-emerald-500 dark:text-emerald-400",
          )}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
