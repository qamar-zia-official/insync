"use server";

import { revalidatePath } from "next/cache";
import { CreateWarehouseRequestSchema } from "@repo/contracts";
import { isApiError } from "../../../lib/api-error";
import { errorState, successState, type ActionState } from "../../../lib/action-state";
import { createWarehouse } from "./api/warehouses.server";

export async function createWarehouseAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const parsed = CreateWarehouseRequestSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    address: {
      name: String(formData.get("addressName") ?? ""),
      line1: String(formData.get("addressLine1") ?? ""),
      line2: String(formData.get("addressLine2") ?? "") || null,
      city: String(formData.get("addressCity") ?? ""),
      region: String(formData.get("addressRegion") ?? "") || null,
      postalCode: String(formData.get("addressPostalCode") ?? ""),
      countryCode: String(formData.get("addressCountryCode") ?? ""),
      phone: String(formData.get("addressPhone") ?? "") || null,
      email: null,
    },
  });

  if (!organizationId || !parsed.success) {
    return errorState(new Error("Check the warehouse details."));
  }

  try {
    const outcome = await createWarehouse(organizationId, parsed.data);
    revalidatePath("/warehouses");
    return successState(`Warehouse "${outcome.data.name}" created.`);
  } catch (error) {
    const message = isApiError(error)
      ? `${error.message} (${error.code})`
      : "Something went wrong.";
    return errorState(new Error(message));
  }
}
