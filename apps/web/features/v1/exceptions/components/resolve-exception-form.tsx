"use client";

import { useActionState } from "react";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/select";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";
import { IDLE_ACTION_STATE } from "../../../../lib/action-state";
import { resolveExceptionAction } from "../actions";

export function ResolveExceptionForm({
  organizationId,
  exceptionId,
}: {
  organizationId: string;
  exceptionId: string;
}) {
  const [state, formAction, pending] = useActionState(
    resolveExceptionAction,
    IDLE_ACTION_STATE,
  );

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="exceptionId" value={exceptionId} />
      <div className="flex flex-wrap items-center gap-2">
        <Select defaultValue="resolved" name="status">
          <SelectTrigger className="w-32" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="resolved">resolved</SelectItem>
            <SelectItem value="dismissed">dismissed</SelectItem>
          </SelectContent>
        </Select>
        <Input
          className="w-48"
          name="note"
          placeholder="Note (optional)"
        />
        <Button disabled={pending} size="sm" type="submit" variant="secondary">
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Working…" : "Resolve"}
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
