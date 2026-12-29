import Link from "next/link";
import { InboxIcon } from "lucide-react";
import type { OrderException } from "@repo/contracts";
import { Badge } from "@repo/ui/components/badge";
import {
  Card,
  CardContent,
  CardHeader,
} from "@repo/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import { formatDate } from "../../../../lib/format";
import { ResolveExceptionForm } from "./resolve-exception-form";

const TYPE_STYLES: Record<OrderException["type"], string> = {
  wms_rejected: "bg-rose-500/10 text-rose-400",
  wms_failed: "bg-rose-500/10 text-rose-400",
  cancellation_failed: "bg-rose-500/10 text-rose-400",
  allocation_failed: "bg-amber-500/10 text-amber-400",
  carrier_failed: "bg-amber-500/10 text-amber-400",
  wms_event_invalid: "bg-amber-500/10 text-amber-400",
  invalid_transition: "bg-amber-500/10 text-amber-400",
  unknown_order: "bg-muted text-muted-foreground",
};

export function ExceptionsQueue({
  exceptions,
  organizationId,
  ordersBasePath,
}: {
  exceptions: readonly OrderException[];
  organizationId: string;
  ordersBasePath: string;
}) {
  if (exceptions.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>Queue is clear</EmptyTitle>
          <EmptyDescription>
            No exceptions to review right now.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {exceptions.map((exception) => (
        <Card key={exception.id}>
          <CardHeader className="flex flex-wrap items-center gap-2">
              <Badge className={TYPE_STYLES[exception.type]} variant="outline">
                {exception.type}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {formatDate(exception.createdAt)}
              </span>
              {exception.orderId ? (
                <Link
                  className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                  href={`${ordersBasePath}/orders/${exception.orderId}`}
                >
                  open order
                </Link>
              ) : null}
          </CardHeader>
          <CardContent>
            <p className="text-sm">{exception.message}</p>
              {exception.status === "open" ? (
                <div className="mt-3">
                  <ResolveExceptionForm
                    exceptionId={exception.id}
                    organizationId={organizationId}
                  />
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {exception.status}
                  {exception.resolutionNote
                    ? ` — ${exception.resolutionNote}`
                    : ""}
                  {exception.resolvedAt
                    ? ` (${formatDate(exception.resolvedAt)})`
                    : ""}
                </p>
              )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
