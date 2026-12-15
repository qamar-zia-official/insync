import type {
  OrderEventRecord,
  OrderRecord,
  ShipmentRecord,
} from "@repo/domain";
import type { OrderRepository } from "../ports/order.repository.port";

export interface GetOrderDeps {
  readonly orders: OrderRepository;
}

export interface GetOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
}

export type GetOrderOutcome =
  | {
      readonly kind: "found";
      readonly order: OrderRecord;
      readonly events: readonly OrderEventRecord[];
      readonly shipment: ShipmentRecord | null;
    }
  | { readonly kind: "not_found" };

export type GetOrder = (input: GetOrderInput) => Promise<GetOrderOutcome>;

export function createGetOrder(deps: GetOrderDeps): GetOrder {
  return async function getOrder(input) {
    const order = await deps.orders.findById(
      input.organizationId,
      input.orderId,
    );
    if (!order) return { kind: "not_found" };

    const [events, shipment] = await Promise.all([
      deps.orders.listEvents(input.organizationId, order.id),
      deps.orders.findShipment(input.organizationId, order.id),
    ]);

    return { kind: "found", order, events, shipment };
  };
}
