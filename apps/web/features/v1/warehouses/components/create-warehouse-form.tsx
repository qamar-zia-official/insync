"use client";

import { useActionState } from "react";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";
import { IDLE_ACTION_STATE } from "../../../../lib/action-state";
import { createWarehouseAction } from "../actions";

export function CreateWarehouseForm({
  organizationId,
}: {
  organizationId: string;
}) {
  const [state, formAction, pending] = useActionState(
    createWarehouseAction,
    IDLE_ACTION_STATE,
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="warehouse-name">Warehouse name</FieldLabel>
            <Input id="warehouse-name" name="name" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-name">
              Address name
            </FieldLabel>
            <Input id="warehouse-address-name" name="addressName" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-line1">Line 1</FieldLabel>
            <Input id="warehouse-address-line1" name="addressLine1" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-line2">Line 2</FieldLabel>
            <Input id="warehouse-address-line2" name="addressLine2" />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-city">City</FieldLabel>
            <Input id="warehouse-address-city" name="addressCity" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-region">Region</FieldLabel>
            <Input id="warehouse-address-region" name="addressRegion" />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-postal">
              Postal code
            </FieldLabel>
            <Input
              id="warehouse-address-postal"
              name="addressPostalCode"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="warehouse-address-country">
              Country code (2 letters)
            </FieldLabel>
            <Input
              id="warehouse-address-country"
              maxLength={2}
              minLength={2}
              name="addressCountryCode"
              required
            />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Button disabled={pending} type="submit">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {pending ? "Creating…" : "Create warehouse"}
          </Button>
          {state.status !== "idle" ? (
            <p
              className={cn(
                "text-sm",
                state.status === "error"
                  ? "text-destructive"
                  : "text-emerald-500 dark:text-emerald-400",
              )}
            >
              {state.message}
            </p>
          ) : null}
        </div>
      </FieldGroup>
    </form>
  );
}
