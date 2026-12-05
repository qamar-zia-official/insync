import type { ProductRecord, ChannelScope } from "@repo/domain";
import type {
  InventoryRepository,
  PageInput,
} from "../ports/inventory.repository.port";

export interface ListProductsDeps {
  readonly inventory: InventoryRepository;
}

export interface ListProductsInput extends PageInput {
  readonly scope: ChannelScope;
}

export interface ListProductsOutcome {
  readonly items: readonly ProductRecord[];
  readonly nextOffset: number | null;
}

export type ListProducts = (
  input: ListProductsInput,
) => Promise<ListProductsOutcome>;

export function createListProducts(deps: ListProductsDeps): ListProducts {
  return async function listProducts(input) {
    return deps.inventory.listProducts(input.scope, {
      limit: input.limit,
      offset: input.offset,
    });
  };
}
