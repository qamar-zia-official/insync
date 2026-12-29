import { Suspense } from "react";
import { connection } from "next/server";
import { Alert, AlertDescription, AlertTitle } from "@repo/ui/components/alert";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { Badge } from "@repo/ui/components/badge";
import { cn } from "@repo/ui/lib/utils";
import { ApiError } from "../../../../lib/api-error";
import { formatDate, formatMoney } from "../../../../lib/format";
import { resolveCurrentOrganization } from "../../../../lib/organization";
import { getOrder } from "../../../../features/v1/orders/api/orders.server";
import {
  OrderStatusBadge,
  OrderStatusHint,
} from "../../../../features/v1/orders/components/orders-table";
import { OrderActionButton } from "../../../../features/v1/orders/components/order-action-button";
import {
  allocateOrderAction,
  cancelOrderAction,
  submitOrderAction,
} from "../../../../features/v1/orders/actions";
import { LoadingCard } from "../../../../components/loading";

const SHIPMENT_STATUS_STYLES: Record<string, string> = {
  label_created: "bg-amber-500/10 text-amber-400",
  in_transit: "bg-sky-500/10 text-sky-400",
  delivered: "bg-emerald-500/10 text-emerald-400",
  exception: "bg-rose-500/10 text-rose-400",
};

function shipmentStatusStyle(status: string): string {
  return SHIPMENT_STATUS_STYLES[status] ?? "bg-muted text-muted-foreground";
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

async function OrderDetail({ orderId }: { orderId: string }) {
  await connection();
  const { current } = await resolveCurrentOrganization();

  if (!current) {
    return (
      <Alert>
        <AlertTitle>No organizations exist yet</AlertTitle>
        <AlertDescription>
          Create one through the API first, then reload.
        </AlertDescription>
      </Alert>
    );
  }

  let detail;
  try {
    detail = await getOrder(current.id, orderId);
  } catch (error) {
    const notFound = error instanceof ApiError && error.code === "not_found";
    const message =
      error instanceof ApiError
        ? `${error.message} (${error.code})`
        : "Unexpected error.";
    return (
      <Alert variant="destructive">
        <AlertTitle>
          {notFound ? "Order not found" : "Could not load order"}
        </AlertTitle>
        <AlertDescription>
          {notFound ? "This order id does not exist." : message}
        </AlertDescription>
      </Alert>
    );
  }

  const { order, events, shipment } = detail.data;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-lg font-semibold">
            {order.externalOrderId}
          </h1>
          <OrderStatusBadge status={order.status} />
          <Badge variant="outline">{order.source}</Badge>
        </div>
        <OrderStatusHint status={order.status} />
      </div>

      <div className="flex flex-wrap gap-2">
        {order.status === "received" ? (
          <>
            <OrderActionButton
              action={allocateOrderAction}
              label="Re-allocate"
              orderId={order.id}
              organizationId={current.id}
              tone="primary"
            />
            <OrderActionButton
              action={submitOrderAction}
              label="Submit to WMS"
              orderId={order.id}
              organizationId={current.id}
              tone="primary"
            />
          </>
        ) : null}
        {["received", "submitted", "accepted", "picking", "packed", "shipped"].includes(
          order.status,
        ) ? (
          <OrderActionButton
            action={cancelOrderAction}
            label="Cancel"
            needsReason
            orderId={order.id}
            organizationId={current.id}
            tone="danger"
          />
        ) : (
          <span className="self-center text-xs text-muted-foreground">
            This order is in a terminal state.
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-2 text-sm">
              <DetailRow label="Customer">
                {order.customerName}
                {order.customerEmail ? (
                  <span className="block text-xs text-muted-foreground">
                    {order.customerEmail}
                  </span>
                ) : null}
              </DetailRow>
              <DetailRow label="Total">
                <span className="font-medium text-primary">
                  {formatMoney(order.totalAmountCents, order.currency)}
                </span>
              </DetailRow>
              <DetailRow label="Warehouse">
                <span className="font-mono text-xs">
                  {order.warehouseId ?? "—"}
                </span>
              </DetailRow>
              <DetailRow label="WMS order">
                <span className="font-mono text-xs">
                  {order.wmsOrderId ?? "—"}
                </span>
              </DetailRow>
              <DetailRow label="Preference">
                <span className="text-xs">
                  {order.shippingPreference ?? "balanced"}
                </span>
              </DetailRow>
              <DetailRow label="Received">
                <span className="text-xs">{formatDate(order.receivedAt)}</span>
              </DetailRow>
              <DetailRow label="Address">
                <span className="text-xs text-muted-foreground">
                  {[
                    order.shippingAddress.line1,
                    order.shippingAddress.line2,
                    order.shippingAddress.city,
                    order.shippingAddress.postalCode,
                    order.shippingAddress.countryCode,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </DetailRow>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Shipment</CardTitle>
          </CardHeader>
          <CardContent>
            {shipment ? (
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>
                    <Badge
                      className={cn(shipmentStatusStyle(shipment.status))}
                      variant="outline"
                    >
                      {shipment.status}
                    </Badge>
                  </dd>
                </div>
                <DetailRow label="Carrier">
                  <span className="text-xs">
                    {shipment.carrier ?? "—"}
                    {shipment.service ? ` · ${shipment.service}` : ""}
                  </span>
                </DetailRow>
                <DetailRow label="Tracking">
                  <span className="font-mono text-xs">
                    {shipment.trackingNumber ?? "—"}
                  </span>
                </DetailRow>
                {shipment.trackingUrl ? (
                  <DetailRow label="Label">
                    <a
                      className="text-xs text-primary underline-offset-2 hover:underline"
                      href={shipment.trackingUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      open label
                    </a>
                  </DetailRow>
                ) : null}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                No shipment yet — a label is purchased when the WMS reports the
                order as packed.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Fulfillment plan</CardTitle>
        </CardHeader>
        <CardContent>
          {order.fulfillmentPlan ? (
            <ul className="flex flex-col gap-2 text-sm">
              {order.fulfillmentPlan.groups.map((group) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 transition-colors hover:border-primary/40"
                  key={group.index}
                >
                  <span className="font-mono text-xs">
                    #{group.index} · {group.warehouseId}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {group.items
                      .map((item) => `${item.quantity}× ${item.sku}`)
                      .join(", ")}
                  </span>
                  <span className="font-mono text-xs text-primary/90">
                    {group.wmsOrderId ?? "not submitted"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No allocation plan — the order targets the default warehouse.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Items</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-2 py-1">SKU</th>
                <th className="px-2 py-1">Title</th>
                <th className="px-2 py-1">Qty</th>
                <th className="px-2 py-1">Unit</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-2 py-1.5 font-mono text-xs text-primary/90">
                    {item.sku}
                  </td>
                  <td className="px-2 py-1.5">{item.title}</td>
                  <td className="px-2 py-1.5">{item.quantity}</td>
                  <td className="px-2 py-1.5">
                    {formatMoney(item.unitPriceCents, order.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Event history</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-3">
            {events.map((event) => (
              <li className="flex items-start gap-3 text-sm" key={event.id}>
                <Badge
                  className="bg-primary/10 text-primary"
                  variant="outline"
                >
                  {event.type}
                </Badge>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {event.fromStatus ? `${event.fromStatus} → ` : ""}
                    {event.toStatus}
                    {event.message ? ` — ${event.message}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground/70">
                    {formatDate(event.createdAt)} · {event.actor}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingCard />}>
      <OrderDetailLoader params={params} />
    </Suspense>
  );
}

async function OrderDetailLoader({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  return <OrderDetail orderId={orderId} />;
}
