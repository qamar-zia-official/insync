import { Suspense } from "react";
import { connection } from "next/server";
import { Alert, AlertDescription, AlertTitle } from "@repo/ui/components/alert";
import { ApiError } from "../../../lib/api-error";
import { resolveCurrentOrganization } from "../../../lib/organization";
import { listExceptions } from "../../../features/v1/exceptions/api/exceptions.server";
import { ExceptionsQueue } from "../../../features/v1/exceptions/components/exceptions-queue";
import { LoadingCard } from "../../../components/loading";

async function ExceptionsSection() {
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

  let exceptions;
  try {
    const response = await listExceptions({
      organizationId: current.id,
      limit: 50,
      offset: 0,
    });
    exceptions = response.data;
  } catch (error) {
    const detail =
      error instanceof ApiError
        ? `${error.message} (${error.code})`
        : "Unexpected error.";
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load exceptions</AlertTitle>
        <AlertDescription>{detail}</AlertDescription>
      </Alert>
    );
  }

  return (
    <ExceptionsQueue
      exceptions={exceptions}
      ordersBasePath=""
      organizationId={current.id}
    />
  );
}

export default function ExceptionsPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold">Exception queue</h1>
        <p className="text-sm text-muted-foreground">Newest 50 entries</p>
      </div>
      <Suspense fallback={<LoadingCard />}>
        <ExceptionsSection />
      </Suspense>
    </section>
  );
}
