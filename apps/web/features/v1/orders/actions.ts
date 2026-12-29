"use server";

import { revalidatePath } from "next/cache";
import { IngestOrdersRequestSchema } from "@repo/contracts";
import { isApiError } from "../../../lib/api-error";
import {
  errorState,
  successState,
  type ActionState,
} from "../../../lib/action-state";
import {
  allocateOrder,
  cancelOrder,
  ingestOrders,
  submitOrder,
} from "./api/orders.server";

function revalidateOrders(orderId?: string) {
  revalidatePath("/orders");
  revalidatePath("/exceptions");
  if (orderId) revalidatePath(`/orders/${orderId}`);
}

function messageFor(error: unknown): string {
  if (isApiError(error)) {
    return `${error.message} (${error.code}${error.requestId ? `, id ${error.requestId}` : ""})`;
  }
  return error instanceof Error && error.message.length > 0
    ? error.message
    : "Something went wrong.";
}

export type OrderActionState = ActionState & { readonly orderId?: string };

export async function ingestOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const itemLines = String(formData.get("items") ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [sku, quantity, unitPriceCents] = line.split(":").map((part) => part.trim());
      return {
        sku: sku ?? "",
        title: sku ?? "",
        quantity: Number(quantity ?? "0"),
        unitPriceCents: Number(unitPriceCents ?? "0"),
      };
    });

  const parsed = IngestOrdersRequestSchema.safeParse({
    organizationId,
    source: "api",
    channelId: null,
    submitToWms: formData.get("submitToWms") === "on",
    warehouseId: null,
    shippingPreference:
      String(formData.get("shippingPreference") ?? "") || undefined,
    orders: [
      {
        externalOrderId: String(formData.get("externalOrderId") ?? ""),
        customerName: String(formData.get("customerName") ?? ""),
        customerEmail: String(formData.get("customerEmail") ?? "") || null,
        shippingAddress: {
          name: String(formData.get("addressName") ?? ""),
          line1: String(formData.get("addressLine1") ?? ""),
          line2: String(formData.get("addressLine2") ?? "") || null,
          city: String(formData.get("addressCity") ?? ""),
          region: String(formData.get("addressRegion") ?? "") || null,
          postalCode: String(formData.get("addressPostalCode") ?? ""),
          countryCode: String(formData.get("addressCountryCode") ?? ""),
          phone: null,
          email: null,
        },
        currency: String(formData.get("currency") ?? ""),
        totalAmountCents: Number(formData.get("totalAmountCents") ?? "0"),
        warehouseId: null,
        items: itemLines,
      },
    ],
  });

  if (!parsed.success) {
    return errorState(
      new Error("Invalid order details — check the highlighted requirements."),
    );
  }

  try {
    const outcome = await ingestOrders(parsed.data);
    const first = outcome.data.results[0];
    revalidateOrders(first?.order.id);
    return successState(
      first?.kind === "created"
        ? `Order created as ${first.order.status}.`
        : "Order already existed — no changes made.",
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function allocateOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    const outcome = await allocateOrder(orderId, { organizationId });
    revalidateOrders(orderId);
    return successState(
      `Allocated into ${outcome.data.groups} warehouse group(s).`,
    );
  } catch (error) {
    return errorState(messageFor(error));
  }
}

export async function submitOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    const outcome = await submitOrder(orderId, { organizationId });
    revalidateOrders(orderId);
    return successState(`Order is now ${outcome.data.order.status}.`);
  } catch (error) {
    return errorState(messageFor(error));
  }
}

export async function cancelOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");
  const reason = String(formData.get("reason") ?? "") || undefined;
  try {
    const outcome = await cancelOrder(orderId, {
      organizationId,
      ...(reason ? { reason } : {}),
    });
    revalidateOrders(orderId);
    return successState(`Order is now ${outcome.data.order.status}.`);
  } catch (error) {
    return errorState(messageFor(error));
  }
}

