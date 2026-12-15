import type {
  ChannelRecord,
  OrderEventRecord,
  OrderExceptionRecord,
  OrderItemRecord,
  OrderRecord,
  OrganizationRecord,
  PendingInstallRecord,
  ShipmentRecord,
  WarehouseRecord,
} from "@repo/domain";
import type {
  ChannelRow,
  OrderEventRow,
  OrderExceptionRow,
  OrderItemRow,
  OrderRow,
  OrganizationRow,
  PendingInstallRow,
  ShipmentRow,
  WarehouseRow,
} from "../../schema/schema";

export function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function toChannelRecord(row: ChannelRow): ChannelRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider as ChannelRecord["provider"],
    externalId: row.externalId,
    name: row.name,
    status: row.status as ChannelRecord["status"],
    installedAt: row.installedAt.toISOString(),
    uninstalledAt: toIso(row.uninstalledAt),
  };
}

export function toOrganizationRecord(
  row: OrganizationRow,
): OrganizationRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPendingInstallRecord(
  row: PendingInstallRow,
): PendingInstallRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider as PendingInstallRecord["provider"],
    externalId: row.externalId,
    state: row.state,
    scopes: row.scopes,
    redirectUri: row.redirectUri,
    callbackHost: row.callbackHost,
    providerTimestamp: row.providerTimestamp,
    requestId: row.requestId,
    userAgent: row.userAgent,
    status: row.status as PendingInstallRecord["status"],
    expiresAt: row.expiresAt.toISOString(),
    claimedAt: toIso(row.claimedAt),
    consumedAt: toIso(row.consumedAt),
    failedAt: toIso(row.failedAt),
    revokedAt: toIso(row.revokedAt),
    failureReason: row.failureReason,
    channelId: row.channelId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toOrderItemRecord(row: OrderItemRow): OrderItemRecord {
  return {
    id: row.id,
    sku: row.sku,
    title: row.title,
    quantity: row.quantity,
    unitPriceCents: row.unitPriceCents,
  };
}

export function toOrderRecord(
  row: OrderRow,
  items: readonly OrderItemRow[],
): OrderRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    channelId: row.channelId,
    source: row.source as OrderRecord["source"],
    externalOrderId: row.externalOrderId,
    status: row.status as OrderRecord["status"],
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    shippingAddress: row.shippingAddress,
    currency: row.currency,
    totalAmountCents: row.totalAmountCents,
    warehouseId: row.warehouseId,
    wmsOrderId: row.wmsOrderId,
    shippingPreference: row.shippingPreference,
    fulfillmentPlan: row.fulfillmentPlan,
    items: items.map(toOrderItemRecord),
    receivedAt: row.receivedAt.toISOString(),
    submittedAt: toIso(row.submittedAt),
    shippedAt: toIso(row.shippedAt),
    deliveredAt: toIso(row.deliveredAt),
    cancelledAt: toIso(row.cancelledAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toOrderEventRecord(row: OrderEventRow): OrderEventRecord {
  return {
    id: row.id,
    orderId: row.orderId,
    type: row.type as OrderEventRecord["type"],
    fromStatus: row.fromStatus as OrderEventRecord["fromStatus"],
    toStatus: row.toStatus as OrderEventRecord["toStatus"],
    message: row.message,
    actor: row.actor,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toShipmentRecord(row: ShipmentRow): ShipmentRecord {
  return {
    id: row.id,
    orderId: row.orderId,
    carrier: row.carrier,
    service: row.service,
    trackingNumber: row.trackingNumber,
    trackingUrl: row.trackingUrl,
    status: row.status as ShipmentRecord["status"],
    shippedAt: toIso(row.shippedAt),
    deliveredAt: toIso(row.deliveredAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toExceptionRecord(
  row: OrderExceptionRow,
): OrderExceptionRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    orderId: row.orderId,
    type: row.type as OrderExceptionRecord["type"],
    status: row.status as OrderExceptionRecord["status"],
    message: row.message,
    details: row.details,
    resolutionNote: row.resolutionNote,
    resolvedBy: row.resolvedBy,
    resolvedAt: toIso(row.resolvedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toWarehouseRecord(row: WarehouseRow): WarehouseRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    address: row.address,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
