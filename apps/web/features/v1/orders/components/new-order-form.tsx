"use client";

import { useActionState } from "react";
import { SHIPPING_PREFERENCES } from "@repo/domain";
import { Button } from "@repo/ui/components/button";
import { Checkbox } from "@repo/ui/components/checkbox";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/select";
import { Spinner } from "@repo/ui/components/spinner";
import { Textarea } from "@repo/ui/components/textarea";
import { cn } from "@repo/ui/lib/utils";
import { IDLE_ACTION_STATE } from "../../../../lib/action-state";
import { ingestOrderAction } from "../actions";

export function NewOrderForm({ organizationId }: { organizationId: string }) {
  const [state, formAction, pending] = useActionState(
    ingestOrderAction,
    IDLE_ACTION_STATE,
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="externalOrderId">External order ID</FieldLabel>
            <Input id="externalOrderId" name="externalOrderId" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="customerName">Customer name</FieldLabel>
            <Input id="customerName" name="customerName" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="customerEmail">Customer email</FieldLabel>
            <Input id="customerEmail" name="customerEmail" type="email" />
          </Field>
          <Field>
            <FieldLabel htmlFor="shippingPreference">
              Shipping preference
            </FieldLabel>
            <Select defaultValue="" name="shippingPreference">
              <SelectTrigger className="w-full" id="shippingPreference">
                <SelectValue placeholder="Balanced (default)" />
              </SelectTrigger>
              <SelectContent>
                {SHIPPING_PREFERENCES.map((preference) => (
                  <SelectItem key={preference} value={preference}>
                    {preference}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <FieldSet className="rounded-lg border p-4">
          <FieldLegend className="text-xs">Shipping address</FieldLegend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="addressName">Name</FieldLabel>
              <Input id="addressName" name="addressName" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressLine1">Line 1</FieldLabel>
              <Input id="addressLine1" name="addressLine1" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressLine2">Line 2</FieldLabel>
              <Input id="addressLine2" name="addressLine2" />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressCity">City</FieldLabel>
              <Input id="addressCity" name="addressCity" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressRegion">Region</FieldLabel>
              <Input id="addressRegion" name="addressRegion" />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressPostalCode">Postal code</FieldLabel>
              <Input id="addressPostalCode" name="addressPostalCode" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="addressCountryCode">
                Country code (2 letters)
              </FieldLabel>
              <Input
                id="addressCountryCode"
                maxLength={2}
                minLength={2}
                name="addressCountryCode"
                required
              />
            </Field>
          </div>
        </FieldSet>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="currency">Currency (3 letters)</FieldLabel>
            <Input
              id="currency"
              maxLength={3}
              minLength={3}
              name="currency"
              placeholder="GBP"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="totalAmountCents">
              Total amount (cents)
            </FieldLabel>
            <Input
              id="totalAmountCents"
              min={0}
              name="totalAmountCents"
              required
              type="number"
            />
          </Field>
          <div className="flex items-end pb-2">
            <Field orientation="horizontal">
              <Checkbox defaultChecked id="submitToWms" name="submitToWms" />
              <FieldLabel htmlFor="submitToWms">Submit to WMS</FieldLabel>
            </Field>
          </div>
        </div>

        <Field>
          <FieldLabel htmlFor="items">
            Items — one per line, format{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-primary">
              sku:quantity:unitPriceCents
            </code>
          </FieldLabel>
          <Textarea
            className="font-mono"
            id="items"
            name="items"
            placeholder={"PUNCH-1:2:6025\nCOG-9:1:1500"}
            rows={3}
          />
        </Field>

        <div className="flex items-center gap-3">
          <Button disabled={pending} type="submit">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {pending ? "Creating…" : "Create order"}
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
