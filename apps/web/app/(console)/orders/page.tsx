import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ORDER_STATUSES } from "@repo/domain";
import { Alert, AlertDescription, AlertTitle } from "@repo/ui/components/alert";
import { Button } from "@repo/ui/components/button";
import { cn } from "@repo/ui/lib/utils";
import { ApiError } from "../../../lib/api-error";
import { resolveCurrentOrganization } from "../../../lib/organization";
import { listOrders } from "../../../features/v1/orders/api/orders.server";
import { OrdersTable } from "../../../features/v1/orders/components/orders-table";
import { LoadingCard } from "../../../components/loading";

async function OrdersSection({ status }: { status: string | undefined }) {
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

  const isStatus = (ORDER_STATUSES as readonly string[]).includes(status ?? "");

  let orders;
  try {
    const response = await listOrders({
      organizationId: current.id,
      ...(isStatus && status ? { status: status as never } : {}),
      limit: 50,
      offset: 0,
    });
    orders = response.data;
  } catch (error) {
    const detail =
      error instanceof ApiError
        ? `${error.message} (${error.code})`
        : "Unexpected error.";
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load orders</AlertTitle>
        <AlertDescription>{detail}</AlertDescription>
      </Alert>
    );
  }

  const filterClass = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs transition-colors",
      active
        ? "border-primary/40 bg-primary/10 text-primary"
        : "text-muted-foreground hover:border-primary/40 hover:text-foreground",
    );

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Link className={filterClass(status === undefined)} href="/orders">
          all
        </Link>
        {ORDER_STATUSES.map((option) => (
          <Link
            className={filterClass(status === option)}
            href={`/orders?status=${option}`}
            key={option}
          >
            {option}
          </Link>
        ))}
      </div>

      <OrdersTable basePath="" orders={orders} />
      <p className="text-xs text-muted-foreground">
        Showing up to 50 most recent orders.
      </p>
    </>
  );
}

export default function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Orders</h1>
          <p className="text-sm text-muted-foreground">
            Live fulfillment pipeline
          </p>
        </div>
        <Button asChild>
          <Link href="/orders/new">New order</Link>
        </Button>
      </div>
      <Suspense fallback={<LoadingCard />}>
        <OrdersSectionLoader searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function OrdersSectionLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const status = Array.isArray(params.status) ? params.status[0] : params.status;
  return <OrdersSection status={status} />;
}
