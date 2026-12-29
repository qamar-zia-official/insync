import Link from "next/link";
import { PackageOpenIcon } from "lucide-react";
import { ORDER_STATUSES, describeOrderStatus } from "@repo/domain";
import type { Order } from "@repo/contracts";
import { Badge } from "@repo/ui/components/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/table";
import { cn } from "@repo/ui/lib/utils";
import { formatDate, formatMoney } from "../../../../lib/format";

const STATUS_STYLES: Record<(typeof ORDER_STATUSES)[number], string> = {
  received: "bg-muted text-muted-foreground",
  submitted: "bg-blue-500/15 text-blue-300",
  accepted: "bg-indigo-500/15 text-indigo-300",
  picking: "bg-sky-500/15 text-sky-300",
  packed: "bg-amber-500/15 text-amber-300",
  shipped: "bg-cyan-500/15 text-cyan-300",
  delivered: "bg-emerald-500/15 text-emerald-300",
  cancelled: "bg-rose-500/15 text-rose-300",
  failed: "bg-rose-500/25 text-rose-200",
};

export function OrderStatusBadge({ status }: { status: Order["status"] }) {
  return (
    <Badge className={STATUS_STYLES[status]} variant="outline">
      {status}
    </Badge>
  );
}

export function OrderStatusHint({ status }: { status: Order["status"] }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {describeOrderStatus(status)}
    </p>
  );
}

export function OrdersTable({
  orders,
  basePath,
}: {
  orders: readonly Order[];
  basePath: string;
}) {
  if (orders.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PackageOpenIcon />
          </EmptyMedia>
          <EmptyTitle>No orders yet</EmptyTitle>
          <EmptyDescription>
            Create the first order to start the fulfillment pipeline.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>External ID</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Total</TableHead>
          <TableHead>Received</TableHead>
          <TableHead>WMS</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orders.map((order) => (
          <TableRow key={order.id}>
            <TableCell>
              <Link
                className={cn(
                  "font-mono text-primary underline-offset-2 hover:underline",
                )}
                href={`${basePath}/orders/${order.id}`}
              >
                {order.externalOrderId}
              </Link>
            </TableCell>
            <TableCell>{order.customerName}</TableCell>
            <TableCell>
              <OrderStatusBadge status={order.status} />
            </TableCell>
            <TableCell>
              {formatMoney(order.totalAmountCents, order.currency)}
            </TableCell>
            <TableCell className="text-muted-foreground">
              {formatDate(order.receivedAt)}
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">
              {order.wmsOrderId ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
