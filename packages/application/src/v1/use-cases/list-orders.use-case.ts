import type { OrderRecord, OrderStatus } from "@repo/domain";
import type {
  OrderRepository,
  PageInput,
} from "../ports/order.repository.port";

export interface ListOrdersDeps {
  readonly orders: OrderRepository;
}

export interface ListOrdersInput extends PageInput {
  readonly organizationId: string;
  readonly status?: OrderStatus;
}

export interface ListOrdersOutcome {
  readonly items: readonly OrderRecord[];
  readonly nextOffset: number | null;
}

export type ListOrders = (
  input: ListOrdersInput,
) => Promise<ListOrdersOutcome>;

export function createListOrders(deps: ListOrdersDeps): ListOrders {
  return async function listOrders(input) {
    return deps.orders.list(input.organizationId, {
      limit: input.limit,
      offset: input.offset,
      ...(input.status ? { status: input.status } : {}),
    });
  };
}
