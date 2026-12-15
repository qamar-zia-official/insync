import type {
  OrderRecord,
  OrderSource,
  ShippingAddressRecord,
  ShippingPreference,
} from "@repo/domain";
import type { Clock } from "../ports/clock.port";
import type { DistanceService } from "../ports/distance-service.port";
import type { ExceptionRepository } from "../ports/exception.repository.port";
import type { Logger } from "../ports/logger.port";
import type {
  CreateOrderItemInput,
  OrderRepository,
} from "../ports/order.repository.port";
import type { OrganizationRepository } from "../ports/organization.repository.port";
import type {
  WarehouseManagementSystem,
} from "../ports/warehouse-management-system.port";
import type { WarehouseRepository } from "../ports/warehouse.repository.port";
import type { AllocateOrder } from "./allocate-order.use-case";
import type { SubmitOrder, SubmitOrderOutcome } from "./submit-order.use-case";

export interface IngestOrderDraft {
  readonly externalOrderId: string;
  readonly customerName: string;
  readonly customerEmail: string | null;
  readonly shippingAddress: ShippingAddressRecord;
  readonly currency: string;
  readonly totalAmountCents: number;
  readonly warehouseId: string | null;
  readonly items: readonly CreateOrderItemInput[];
}

export interface IngestOrdersInput {
  readonly organizationId: string;
  readonly source: OrderSource;
  readonly channelId: string | null;
  readonly submitToWms: boolean;
  readonly warehouseId: string | null;
  readonly shippingPreference: ShippingPreference | null;
  readonly orders: readonly IngestOrderDraft[];
  readonly actor: string;
}

export interface IngestSubmissionResult {
  readonly kind: "submitted" | "skipped" | "failed";
  readonly wmsOrderId: string | null;
  readonly message: string | null;
}

export interface OrderIngestResult {
  readonly kind: "created" | "duplicate";
  readonly order: OrderRecord;
  readonly submission: IngestSubmissionResult | null;
}

export type IngestOrdersOutcome =
  | { readonly kind: "ingested"; readonly results: readonly OrderIngestResult[] }
  | { readonly kind: "organization_not_found" };

export interface IngestOrdersDeps {
  readonly organizations: OrganizationRepository;
  readonly orders: OrderRepository;
  readonly exceptions: ExceptionRepository;
  readonly warehouses: WarehouseRepository;
  readonly wms: WarehouseManagementSystem;
  readonly distances: DistanceService | null;
  readonly allocateOrder: AllocateOrder;
  readonly submitOrder: SubmitOrder;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly defaultWarehouseId: string;
}

export type IngestOrders = (
  input: IngestOrdersInput,
) => Promise<IngestOrdersOutcome>;

function toSubmission(outcome: SubmitOrderOutcome): IngestSubmissionResult {
  switch (outcome.kind) {
    case "submitted":
      return {
        kind: "submitted",
        wmsOrderId: outcome.order.wmsOrderId,
        message: null,
      };
    case "already_submitted":
      return {
        kind: "skipped",
        wmsOrderId: outcome.order.wmsOrderId,
        message: null,
      };
    case "wms_rejected":
      return {
        kind: "failed",
        wmsOrderId: null,
        message: outcome.reason,
      };
    case "wms_failed":
      return {
        kind: "failed",
        wmsOrderId: null,
        message: outcome.error,
      };
    case "invalid_status":
      return {
        kind: "failed",
        wmsOrderId: null,
        message: `invalid_status:${outcome.status}`,
      };
    case "not_found":
      return { kind: "failed", wmsOrderId: null, message: "not_found" };
  }
}

export function createIngestOrders(deps: IngestOrdersDeps): IngestOrders {
  return async function ingestOrders(input) {
    const organization = await deps.organizations.findById(
      input.organizationId,
    );
    if (!organization) return { kind: "organization_not_found" };

    const results: OrderIngestResult[] = [];

    for (const draft of input.orders) {
      const receivedAt = deps.clock.now().toISOString();
      const warehouseId =
        input.warehouseId ?? draft.warehouseId ?? deps.defaultWarehouseId;
      const created = await deps.orders.createIfAbsent({
        organizationId: input.organizationId,
        channelId: input.channelId,
        source: input.source,
        externalOrderId: draft.externalOrderId,
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        shippingAddress: draft.shippingAddress,
        currency: draft.currency,
        totalAmountCents: draft.totalAmountCents,
        warehouseId,
        shippingPreference: input.shippingPreference,
        items: draft.items,
        receivedAt,
      });

      if (created.kind === "created") {
        await deps.orders.appendEvent({
          organizationId: input.organizationId,
          orderId: created.order.id,
          type: "received",
          fromStatus: null,
          toStatus: "received",
          message: null,
          actor: input.actor,
          at: receivedAt,
        });
      }

      let order = created.order;
      let submission: IngestSubmissionResult | null = null;

      const submitNow = async (): Promise<IngestSubmissionResult> => {
        if (order.status === "received" && !order.wmsOrderId) {
          const outcome = await deps.submitOrder({
            organizationId: input.organizationId,
            orderId: order.id,
            warehouseId,
            actor: input.actor,
          });
          const result = toSubmission(outcome);
          if (
            outcome.kind === "submitted" ||
            outcome.kind === "already_submitted" ||
            outcome.kind === "wms_rejected" ||
            outcome.kind === "wms_failed"
          ) {
            order = outcome.order;
          }
          return result;
        }
        return {
          kind: "skipped",
          wmsOrderId: order.wmsOrderId,
          message: null,
        };
      };

      if (input.submitToWms) {
        const allocation = await deps.allocateOrder({
          organizationId: input.organizationId,
          orderId: order.id,
          actor: input.actor,
        });
        if (allocation.kind === "allocated") {
          submission = await submitNow();
        } else if (
          allocation.kind === "allocation_failed" &&
          allocation.reason === "no_active_warehouses"
        ) {
          submission = await submitNow();
        } else if (allocation.kind === "allocation_failed") {
          await deps.exceptions.create({
            organizationId: input.organizationId,
            orderId: order.id,
            type: "allocation_failed",
            message: allocation.reason,
            details: { reason: allocation.reason },
            createdAt: deps.clock.now().toISOString(),
          });
          submission = {
            kind: "failed",
            wmsOrderId: null,
            message: allocation.reason,
          };
          deps.logger.warn("order.ingest.allocation_failed", {
            organizationId: input.organizationId,
            orderId: order.id,
            reason: allocation.reason,
          });
        } else {
          submission = {
            kind: "failed",
            wmsOrderId: null,
            message: `allocation:${allocation.kind}`,
          };
        }
      }

      deps.logger.info("order.ingested", {
        organizationId: input.organizationId,
        orderId: order.id,
        source: input.source,
        externalOrderId: order.externalOrderId,
        kind: created.kind,
        submission: submission?.kind ?? null,
      });

      results.push({
        kind: created.kind === "created" ? "created" : "duplicate",
        order,
        submission,
      });
    }

    return { kind: "ingested", results };
  };
}
