import { Suspense } from "react";
import { connection } from "next/server";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { resolveCurrentOrganization } from "../../../../lib/organization";
import { NewOrderForm } from "../../../../features/v1/orders/components/new-order-form";
import { LoadingCard } from "../../../../components/loading";

async function NewOrderSection() {
  await connection();
  const { current } = await resolveCurrentOrganization();

  if (!current) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          No organizations exist yet — create one through the API first.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">New order</CardTitle>
        <CardDescription>
          Creates the order and (by default) submits it to the warehouse
          immediately.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <NewOrderForm organizationId={current.id} />
      </CardContent>
    </Card>
  );
}

export default function NewOrderPage() {
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Suspense fallback={<LoadingCard />}>
        <NewOrderSection />
      </Suspense>
    </section>
  );
}
