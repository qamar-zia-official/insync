import type {
  OrderEventRecord,
  OrderRecord,
  ShipmentRecord,
} from "@repo/domain";
import { AppError } from "@repo/domain";
import type {
  AppendOrderEventInput,
  CreateOrderInput,
  CreateOrderResult,
  ListOrdersQuery,
  OrderRepository,
  Page,
  SaveOrderPlanInput,
  TrackedShipment,
  TransitionOrderInput,
  UpsertShipmentInput,
} from "@repo/application/v1";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../client";
import {
  orderEvents,
  orderItems,
  orders,
  shipments,
} from "../../schema/schema";
import type { OrderItemRow } from "../../schema/schema";
import {
  toOrderEventRecord,
  toOrderRecord,
  toShipmentRecord,
} from "./mappers";

async function loadItems(
  db: Database,
  orderIds: readonly string[],
): Promise<Map<string, OrderItemRow[]>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, [...orderIds]));
  const result = new Map<string, OrderItemRow[]>();
  for (const row of rows) {
    const list = result.get(row.orderId) ?? [];
    list.push(row);
    result.set(row.orderId, list);
  }
  return result;
}

export function createOrderRepository(db: Database): OrderRepository {
  async function findRow(
    organizationId: string,
    orderId: string,
  ) {
    const [row] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.organizationId, organizationId),
          eq(orders.id, orderId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function hydrate(row: (typeof orders.$inferSelect)): Promise<OrderRecord> {
    const items = await loadItems(db, [row.id]);
    return toOrderRecord(row, items.get(row.id) ?? []);
  }

  return {
    async createIfAbsent(input: CreateOrderInput): Promise<CreateOrderResult> {
      const now = new Date(input.receivedAt);
      const [created] = await db
        .insert(orders)
        .values({
          organizationId: input.organizationId,
          channelId: input.channelId,
          source: input.source,
          externalOrderId: input.externalOrderId,
          status: "received",
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          shippingAddress: input.shippingAddress,
          currency: input.currency,
          totalAmountCents: input.totalAmountCents,
          warehouseId: input.warehouseId,
          shippingPreference: input.shippingPreference,
          receivedAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({
          target: [
            orders.organizationId,
            orders.source,
            orders.externalOrderId,
          ],
        })
        .returning();

      if (created) {
        const items = await db
          .insert(orderItems)
          .values(
            input.items.map((item) => ({
              orderId: created.id,
              sku: item.sku,
              title: item.title,
              quantity: item.quantity,
              unitPriceCents: item.unitPriceCents,
            })),
          )
          .returning();
        return {
          kind: "created",
          order: toOrderRecord(created, items),
        };
      }

      const [existing] = await db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.organizationId, input.organizationId),
            eq(orders.source, input.source),
            eq(orders.externalOrderId, input.externalOrderId),
          ),
        )
        .limit(1);
      if (!existing) {
        throw new AppError("internal", {
          context: { operation: "order.createIfAbsent" },
        });
      }
      return { kind: "existing", order: await hydrate(existing) };
    },

    async findById(organizationId, orderId) {
      const row = await findRow(organizationId, orderId);
      return row ? hydrate(row) : null;
    },

    async findByExternalId(organizationId, source, externalOrderId) {
      const [row] = await db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.organizationId, organizationId),
            eq(orders.source, source),
            eq(orders.externalOrderId, externalOrderId),
          ),
        )
        .limit(1);
      return row ? hydrate(row) : null;
    },

    async list(
      organizationId: string,
      query: ListOrdersQuery,
    ): Promise<Page<OrderRecord>> {
      const conditions = [eq(orders.organizationId, organizationId)];
      if (query.status) {
        conditions.push(eq(orders.status, query.status));
      }
      const rows = await db
        .select()
        .from(orders)
        .where(and(...conditions))
        .orderBy(desc(orders.receivedAt), asc(orders.id))
        .limit(query.limit)
        .offset(query.offset);
      const items = await loadItems(
        db,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) =>
          toOrderRecord(row, items.get(row.id) ?? []),
        ),
        nextOffset:
          rows.length === query.limit ? query.offset + rows.length : null,
      };
    },

    async transition(input: TransitionOrderInput) {
      const existing = await findRow(input.organizationId, input.orderId);
      if (!existing || !input.from.includes(existing.status as OrderRecord["status"])) {
        return null;
      }
      const at = new Date(input.at);
      const values: Partial<typeof orders.$inferInsert> = {
        status: input.to,
        updatedAt: at,
      };
      if (input.wmsOrderId !== undefined) {
        values.wmsOrderId = input.wmsOrderId;
      }
      if (input.to === "submitted") {
        values.submittedAt = existing.submittedAt ?? at;
      }
      if (input.to === "shipped") {
        values.shippedAt = existing.shippedAt ?? at;
      }
      if (input.to === "delivered") {
        values.deliveredAt = existing.deliveredAt ?? at;
      }
      if (input.to === "cancelled") {
        values.cancelledAt = existing.cancelledAt ?? at;
      }

      const [row] = await db
        .update(orders)
        .set(values)
        .where(
          and(
            eq(orders.organizationId, input.organizationId),
            eq(orders.id, input.orderId),
            inArray(orders.status, [...input.from]),
          ),
        )
        .returning();
      return row ? hydrate(row) : null;
    },

    async appendEvent(
      input: AppendOrderEventInput,
    ): Promise<OrderEventRecord> {
      const [row] = await db
        .insert(orderEvents)
        .values({
          orderId: input.orderId,
          type: input.type,
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          message: input.message,
          actor: input.actor,
          createdAt: new Date(input.at),
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "order.appendEvent" },
        });
      }
      return toOrderEventRecord(row);
    },

    async listEvents(organizationId, orderId) {
      const rows = await db
        .select({ event: orderEvents })
        .from(orderEvents)
        .innerJoin(orders, eq(orders.id, orderEvents.orderId))
        .where(
          and(
            eq(orders.organizationId, organizationId),
            eq(orderEvents.orderId, orderId),
          ),
        )
        .orderBy(asc(orderEvents.createdAt), asc(orderEvents.id));
      return rows.map((row) => toOrderEventRecord(row.event));
    },

    async upsertShipment(
      input: UpsertShipmentInput,
    ): Promise<ShipmentRecord> {
      const existing = await this.findShipment(
        input.organizationId,
        input.orderId,
      );
      const at = new Date(input.at);
      const [row] = await db
        .insert(shipments)
        .values({
          orderId: input.orderId,
          carrier: input.carrier ?? existing?.carrier ?? null,
          service: input.service ?? existing?.service ?? null,
          trackingNumber:
            input.trackingNumber ?? existing?.trackingNumber ?? null,
          trackingUrl: input.trackingUrl ?? existing?.trackingUrl ?? null,
          status: input.status,
          shippedAt: input.shippedAt
            ? new Date(input.shippedAt)
            : existing?.shippedAt
              ? new Date(existing.shippedAt)
              : null,
          deliveredAt: input.deliveredAt
            ? new Date(input.deliveredAt)
            : existing?.deliveredAt
              ? new Date(existing.deliveredAt)
              : null,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [shipments.orderId],
          set: {
            carrier: input.carrier ?? existing?.carrier ?? null,
            service: input.service ?? existing?.service ?? null,
            trackingNumber:
              input.trackingNumber ?? existing?.trackingNumber ?? null,
            trackingUrl: input.trackingUrl ?? existing?.trackingUrl ?? null,
            status: input.status,
            shippedAt: input.shippedAt
              ? new Date(input.shippedAt)
              : existing?.shippedAt
                ? new Date(existing.shippedAt)
                : null,
            deliveredAt: input.deliveredAt
              ? new Date(input.deliveredAt)
              : existing?.deliveredAt
                ? new Date(existing.deliveredAt)
                : null,
            updatedAt: at,
          },
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "order.upsertShipment" },
        });
      }
      return toShipmentRecord(row);
    },

    async findShipment(organizationId, orderId) {
      const [row] = await db
        .select({ shipment: shipments })
        .from(shipments)
        .innerJoin(orders, eq(orders.id, shipments.orderId))
        .where(
          and(
            eq(orders.organizationId, organizationId),
            eq(shipments.orderId, orderId),
          ),
        )
        .limit(1);
      return row ? toShipmentRecord(row.shipment) : null;
    },

    async savePlan(input: SaveOrderPlanInput) {
      const [row] = await db
        .update(orders)
        .set({
          fulfillmentPlan: input.plan,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(orders.organizationId, input.organizationId),
            eq(orders.id, input.orderId),
          ),
        )
        .returning();
      return row ? hydrate(row) : null;
    },

    async findShipmentByTracking(
      trackingNumber: string,
    ): Promise<TrackedShipment | null> {
      const [row] = await db
        .select({ shipment: shipments, order: orders })
        .from(shipments)
        .innerJoin(orders, eq(orders.id, shipments.orderId))
        .where(eq(shipments.trackingNumber, trackingNumber))
        .limit(1);
      if (!row) return null;
      return {
        organizationId: row.order.organizationId,
        orderId: row.order.id,
        shipment: toShipmentRecord(row.shipment),
      };
    },
  };
}
