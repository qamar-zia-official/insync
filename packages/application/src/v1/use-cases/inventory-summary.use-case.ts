import type { InventorySummary, ChannelScope } from "@repo/domain";
import type { InventoryRepository } from "../ports/inventory.repository.port";

export interface InventorySummaryDeps {
  readonly inventory: InventoryRepository;
}

export interface InventorySummaryInput {
  readonly scope: ChannelScope;
  readonly lowStockThreshold: number;
}

export type InventorySummaryQuery = (
  input: InventorySummaryInput,
) => Promise<InventorySummary>;

export function createInventorySummary(
  deps: InventorySummaryDeps,
): InventorySummaryQuery {
  return async function inventorySummary(input) {
    return deps.inventory.summarize(input.scope, input.lowStockThreshold);
  };
}
