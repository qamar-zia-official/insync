import { Suspense } from "react";
import { connection } from "next/server";
import { Alert, AlertDescription, AlertTitle } from "@repo/ui/components/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { ApiError } from "../../../lib/api-error";
import { resolveCurrentOrganization } from "../../../lib/organization";
import { listWarehouses } from "../../../features/v1/warehouses/api/warehouses.server";
import { WarehousesTable } from "../../../features/v1/warehouses/components/warehouses-table";
import { CreateWarehouseForm } from "../../../features/v1/warehouses/components/create-warehouse-form";
import { LoadingCard } from "../../../components/loading";

async function WarehousesSection() {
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

  let warehouses;
  try {
    const response = await listWarehouses(current.id);
    warehouses = response.data;
  } catch (error) {
    const detail =
      error instanceof ApiError
        ? `${error.message} (${error.code})`
        : "Unexpected error.";
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load warehouses</AlertTitle>
        <AlertDescription>{detail}</AlertDescription>
      </Alert>
    );
  }

  return (
    <>
      <WarehousesTable warehouses={warehouses} />
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Add a warehouse</CardTitle>
          <CardDescription>
            Addresses drive allocation distances and Shippo rate quotes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateWarehouseForm organizationId={current.id} />
        </CardContent>
      </Card>
    </>
  );
}

export default function WarehousesPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold">Warehouses</h1>
        <p className="text-sm text-muted-foreground">
          Fulfillment locations for the selected organization.
        </p>
      </div>
      <Suspense fallback={<LoadingCard />}>
        <WarehousesSection />
      </Suspense>
    </section>
  );
}
