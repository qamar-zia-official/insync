import type { InventoryLevelRecord, ChannelScope } from "@repo/domain";
import type {
  InventoryRepository,
  PageInput,
} from "../ports/inventory.repository.port";

export interface ListLevelsDeps {
  readonly inventory: InventoryRepository;
}

export interface ListLevelsInput extends PageInput {
  readonly scope: ChannelScope;
  readonly locationExternalId?: string;
}

export interface ListLevelsOutcome {
  readonly items: readonly InventoryLevelRecord[];
  readonly nextOffset: number | null;
}

export type ListLevels = (
  input: ListLevelsInput,
) => Promise<ListLevelsOutcome>;

export function createListLevels(deps: ListLevelsDeps): ListLevels {
  return async function listLevels(input) {
    return deps.inventory.listLevels(input.scope, {
      limit: input.limit,
      offset: input.offset,
      locationExternalId: input.locationExternalId,
    });
  };
}
