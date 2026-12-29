"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

const ORG_COOKIE = "fulfillment_console_org";

export async function selectOrganizationAction(formData: FormData): Promise<void> {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (!organizationId) return;

  const cookieStore = await cookies();
  cookieStore.set(ORG_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  revalidatePath("/orders");
  revalidatePath("/exceptions");
  revalidatePath("/warehouses");
}
