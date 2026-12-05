import type { LocationRecord, ChannelScope } from "@repo/domain";
import type { InventoryRepository } from "../ports/inventory.repository.port";

export interface ListLocationsDeps {
  readonly inventory: InventoryRepository;
}

export type ListLocations = (
  scope: ChannelScope,
) => Promise<readonly LocationRecord[]>;

export function createListLocations(
  deps: ListLocationsDeps,
): ListLocations {
  return async function listLocations(scope) {
    return deps.inventory.listLocations(scope);
  };
}
