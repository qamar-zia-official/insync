"use client";

import { Alert, AlertDescription, AlertTitle } from "@repo/ui/components/alert";
import { Button } from "@repo/ui/components/button";

export default function ConsoleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>The console hit an unexpected error</AlertTitle>
      <AlertDescription>
        {error.message}
        {error.digest ? ` (digest ${error.digest})` : ""}
      </AlertDescription>
      <Button className="w-fit" onClick={reset} size="sm" variant="outline">
        Try again
      </Button>
    </Alert>
  );
}
