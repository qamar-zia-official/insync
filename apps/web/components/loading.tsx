import { Skeleton } from "@repo/ui/components/skeleton";

/**
 * Loading placeholder for Suspense boundaries: a card-shaped skeleton that
 * keeps the shell layout stable while data streams in.
 */
export function LoadingCard() {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed p-6">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
