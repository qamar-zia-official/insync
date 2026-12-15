import type {
  ChannelCredentials,
  ChannelRecord,
  ChannelScope,
  FulfillmentPlanRecord,
  OrderEventRecord,
  OrderExceptionRecord,
  OrderRecord,
  OrganizationRecord,
  PendingInstallRecord,
  ShipmentRecord,
  ShippingRateRecord,
  WarehouseRecord,
} from "@repo/domain";
import type { Clock } from "../v1/ports/clock.port";
import type { IdGenerator } from "../v1/ports/id-generator.port";
import type { LogFields, Logger } from "../v1/ports/logger.port";
import type { ChannelRepository } from "../v1/ports/channel.repository.port";
import type { OrganizationRepository } from "../v1/ports/organization.repository.port";
import type { PendingInstallRepository } from "../v1/ports/pending-install.repository.port";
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
} from "../v1/ports/order.repository.port";
import type {
  CreateWarehouseInput,
  WarehouseRepository,
} from "../v1/ports/warehouse.repository.port";
import type {
  FetchTrackingInput,
  PurchaseLabelInput,
  QuoteShipmentInput,
  ShippingProvider,
  TrackingStatus,
} from "../v1/ports/shipping.port";
import type {
  NotificationSender,
  SendNotificationInput,
} from "../v1/ports/notification-sender.port";
import type {
  ExceptionRepository,
  ListExceptionsQuery,
  ResolveExceptionInput,
} from "../v1/ports/exception.repository.port";
import type {
  ClaimWmsEventInput,
  ClaimWmsEventResult,
  WmsEventRepository,
} from "../v1/ports/wms-event.repository.port";
import type {
  CancelOrderAtWmsInput,
  SubmitOrderToWmsInput,
  WmsAvailabilityInput,
  WarehouseManagementSystem,
} from "../v1/ports/warehouse-management-system.port";
import type {
  ClaimWebhookInput,
  ClaimWebhookResult,
  WebhookEventRepository,
} from "../v1/ports/webhook-event.repository.port";

export function createFixedClock(initial: Date): Clock & {
  advance(ms: number): void;
  set(value: Date): void;
} {
  let current = new Date(initial.getTime());
  return {
    now() {
      return new Date(current.getTime());
    },
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
    set(value) {
      current = new Date(value.getTime());
    },
  };
}

export function createSequentialIdGenerator(prefix = "id"): IdGenerator {
  let n = 0;
  return {
    next() {
      n += 1;
      return `${prefix}_${n}`;
    },
  };
}

export interface CapturedLog {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly event: string;
  readonly fields: LogFields | undefined;
}

export function createCapturingLogger(): Logger & {
  readonly entries: readonly CapturedLog[];
} {
  const entries: CapturedLog[] = [];
  const add =
    (level: CapturedLog["level"]) =>
    (event: string, fields?: LogFields): void => {
      entries.push({ level, event, fields });
    };
  return {
    entries,
    debug: add("debug"),
    info: add("info"),
    warn: add("warn"),
    error: add("error"),
  };
}

export function createFakeChannelRepository(): ChannelRepository & {
  readonly channels: Map<string, ChannelRecord>;
} {
  const channels = new Map<string, ChannelRecord>();
  const credentials = new Map<string, ChannelCredentials>();
  const scopeKey = (scope: ChannelScope): string =>
    `${scope.organizationId}:${scope.provider}:${scope.externalId}`;

  return {
    channels,
    async upsert(input) {
      const key = `${input.organizationId}:${input.provider}:${input.externalId}`;
      const existing = channels.get(key);
      const channel: ChannelRecord = {
        id: existing?.id ?? `channel_${channels.size + 1}`,
        organizationId: input.organizationId,
        provider: input.provider,
        externalId: input.externalId,
        name: input.name,
        status: input.status,
        installedAt: input.installedAt,
        uninstalledAt: input.uninstalledAt,
      };
      channels.set(key, channel);
      return channel;
    },
    async find(scope) {
      return channels.get(scopeKey(scope)) ?? null;
    },
    async findById(organizationId, channelId) {
      return (
        [...channels.values()].find(
          (channel) =>
            channel.organizationId === organizationId &&
            channel.id === channelId,
        ) ?? null
      );
    },
    async findByProviderExternalId(provider, externalId) {
      return (
        [...channels.values()].find(
          (channel) =>
            channel.provider === provider &&
            channel.externalId === externalId,
        ) ?? null
      );
    },
    async listByOrganization(organizationId) {
      return [...channels.values()].filter(
        (channel) => channel.organizationId === organizationId,
      );
    },
    async markUninstalled(scope, at) {
      const existing = channels.get(scopeKey(scope));
      if (!existing) return null;
      const updated: ChannelRecord = {
        ...existing,
        status: "uninstalled",
        uninstalledAt: at,
      };
      channels.set(scopeKey(scope), updated);
      return updated;
    },
    async saveCredentials(scope, value) {
      credentials.set(scopeKey(scope), value);
    },
    async getCredentials(scope) {
      return credentials.get(scopeKey(scope)) ?? null;
    },
  };
}

export function createFakeOrganizationRepository(): OrganizationRepository & {
  readonly organizations: Map<string, OrganizationRecord>;
} {
  const organizations = new Map<string, OrganizationRecord>();
  let n = 0;
  const now = new Date(0).toISOString();

  return {
    organizations,
    async create(input) {
      n += 1;
      const organization: OrganizationRecord = {
        id: `org_${n}`,
        name: input.name,
        slug: input.slug,
        createdAt: now,
        updatedAt: now,
      };
      organizations.set(organization.id, organization);
      return organization;
    },
    async findById(id) {
      return organizations.get(id) ?? null;
    },
    async findBySlug(slug) {
      return (
        [...organizations.values()].find(
          (organization) => organization.slug === slug,
        ) ?? null
      );
    },
    async list() {
      return [...organizations.values()];
    },
  };
}

export function createFakePendingInstallRepository(): PendingInstallRepository & {
  readonly installs: Map<string, PendingInstallRecord>;
} {
  const installs = new Map<string, PendingInstallRecord>();
  let n = 0;

  function update(
    id: string,
    patch: Partial<PendingInstallRecord>,
  ): PendingInstallRecord {
    const existing = installs.get(id)!;
    const next = { ...existing, ...patch };
    installs.set(id, next);
    return next;
  }

  return {
    installs,
    async create(input) {
      n += 1;
      const install: PendingInstallRecord = {
        id: `pending_${n}`,
        organizationId: input.organizationId,
        provider: input.provider,
        externalId: input.externalId,
        state: input.state,
        scopes: [...input.scopes],
        redirectUri: input.redirectUri,
        callbackHost: null,
        providerTimestamp: null,
        requestId: input.requestId,
        userAgent: input.userAgent,
        status: "pending",
        expiresAt: input.expiresAt,
        claimedAt: null,
        consumedAt: null,
        failedAt: null,
        revokedAt: null,
        failureReason: null,
        channelId: null,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      };
      installs.set(install.id, install);
      return install;
    },
    async revokePending(input) {
      let revoked = 0;
      for (const install of installs.values()) {
        if (
          install.organizationId === input.organizationId &&
          install.provider === input.provider &&
          install.externalId === input.externalId &&
          install.status === "pending"
        ) {
          update(install.id, {
            status: "revoked",
            revokedAt: input.at,
            updatedAt: input.at,
          });
          revoked += 1;
        }
      }
      return revoked;
    },
    async claim(input) {
      const install = [...installs.values()].find(
        (candidate) =>
          candidate.state === input.state &&
          candidate.provider === input.provider &&
          (input.externalId === undefined ||
            candidate.externalId === input.externalId) &&
          candidate.status === "pending" &&
          candidate.expiresAt > input.at,
      );
      if (!install) return null;
      return update(install.id, {
        status: "processing",
        claimedAt: input.at,
        callbackHost: input.callbackHost,
        providerTimestamp: input.providerTimestamp,
        updatedAt: input.at,
      });
    },
    async complete(input) {
      const install = installs.get(input.pendingInstallId);
      if (!install || install.status !== "processing") return null;
      return update(install.id, {
        status: "consumed",
        channelId: input.channelId,
        consumedAt: input.at,
        updatedAt: input.at,
      });
    },
    async fail(input) {
      const install = installs.get(input.pendingInstallId);
      if (
        !install ||
        (install.status !== "pending" && install.status !== "processing")
      ) {
        return null;
      }
      return update(install.id, {
        status: "failed",
        failureReason: input.reason,
        failedAt: input.at,
        updatedAt: input.at,
      });
    },
  };
}

export function createFakeOrderRepository(): OrderRepository & {
  readonly orders: Map<string, OrderRecord>;
  readonly events: Map<string, OrderEventRecord>;
  readonly shipments: Map<string, ShipmentRecord>;
} {
  const orders = new Map<string, OrderRecord>();
  const events = new Map<string, OrderEventRecord>();
  const shipments = new Map<string, ShipmentRecord>();
  let orderSequence = 0;
  let itemSequence = 0;
  let eventSequence = 0;
  let shipmentSequence = 0;

  const externalKey = (
    organizationId: string,
    source: string,
    externalOrderId: string,
  ): string => `${organizationId}:${source}:${externalOrderId}`;
  const externalIndex = new Map<string, string>();

  function toCreated(input: CreateOrderInput): OrderRecord {
    orderSequence += 1;
    const id = `order_${orderSequence}`;
    const items = input.items.map((item) => {
      itemSequence += 1;
      return {
        id: `item_${itemSequence}`,
        sku: item.sku,
        title: item.title,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
      };
    });
    return {
      id,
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
      fulfillmentPlan: null,
      wmsOrderId: null,
      items,
      receivedAt: input.receivedAt,
      submittedAt: null,
      shippedAt: null,
      deliveredAt: null,
      cancelledAt: null,
      createdAt: input.receivedAt,
      updatedAt: input.receivedAt,
    };
  }

  function findById(organizationId: string, orderId: string) {
    const order = orders.get(orderId);
    return order && order.organizationId === organizationId ? order : null;
  }

  return {
    orders,
    events,
    shipments,

    async createIfAbsent(input): Promise<CreateOrderResult> {
      const key = externalKey(
        input.organizationId,
        input.source,
        input.externalOrderId,
      );
      const existingId = externalIndex.get(key);
      if (existingId) {
        const existing = orders.get(existingId);
        if (existing) return { kind: "existing", order: existing };
      }
      const order = toCreated(input);
      orders.set(order.id, order);
      externalIndex.set(key, order.id);
      return { kind: "created", order };
    },

    async findById(organizationId, orderId) {
      return findById(organizationId, orderId);
    },

    async findByExternalId(organizationId, source, externalOrderId) {
      const id = externalIndex.get(
        externalKey(organizationId, source, externalOrderId),
      );
      return id ? (orders.get(id) ?? null) : null;
    },

    async list(organizationId, query: ListOrdersQuery): Promise<Page<OrderRecord>> {
      const all = [...orders.values()].filter(
        (order) =>
          order.organizationId === organizationId &&
          (query.status === undefined || order.status === query.status),
      );
      const items = all.slice(query.offset, query.offset + query.limit);
      return {
        items,
        nextOffset:
          query.offset + items.length < all.length
            ? query.offset + items.length
            : null,
      };
    },

    async transition(input: TransitionOrderInput) {
      const existing = findById(input.organizationId, input.orderId);
      if (!existing || !input.from.includes(existing.status)) return null;
      const updated: OrderRecord = {
        ...existing,
        status: input.to,
        wmsOrderId: input.wmsOrderId ?? existing.wmsOrderId,
        submittedAt:
          input.to === "submitted"
            ? (existing.submittedAt ?? input.at)
            : existing.submittedAt,
        shippedAt:
          input.to === "shipped" ? (existing.shippedAt ?? input.at) : existing.shippedAt,
        deliveredAt:
          input.to === "delivered"
            ? (existing.deliveredAt ?? input.at)
            : existing.deliveredAt,
        cancelledAt:
          input.to === "cancelled"
            ? (existing.cancelledAt ?? input.at)
            : existing.cancelledAt,
        updatedAt: input.at,
      };
      orders.set(updated.id, updated);
      return updated;
    },

    async appendEvent(input: AppendOrderEventInput) {
      eventSequence += 1;
      const event: OrderEventRecord = {
        id: `event_${eventSequence}`,
        orderId: input.orderId,
        type: input.type,
        fromStatus: input.fromStatus,
        toStatus: input.toStatus,
        message: input.message,
        actor: input.actor,
        createdAt: input.at,
      };
      events.set(event.id, event);
      return event;
    },

    async listEvents(organizationId, orderId) {
      if (!findById(organizationId, orderId)) return [];
      return [...events.values()].filter((event) => event.orderId === orderId);
    },

    async upsertShipment(input: UpsertShipmentInput) {
      const existing = shipments.get(input.orderId);
      const shipment: ShipmentRecord = {
        id: existing?.id ?? `shipment_${(shipmentSequence += 1)}`,
        orderId: input.orderId,
        carrier: input.carrier ?? existing?.carrier ?? null,
        service: input.service ?? existing?.service ?? null,
        trackingNumber:
          input.trackingNumber ?? existing?.trackingNumber ?? null,
        trackingUrl: input.trackingUrl ?? existing?.trackingUrl ?? null,
        status: input.status,
        shippedAt: input.shippedAt ?? existing?.shippedAt ?? null,
        deliveredAt: input.deliveredAt ?? existing?.deliveredAt ?? null,
        createdAt: existing?.createdAt ?? input.at,
        updatedAt: input.at,
      };
      shipments.set(input.orderId, shipment);
      return shipment;
    },

    async findShipment(organizationId, orderId) {
      if (!findById(organizationId, orderId)) return null;
      return shipments.get(orderId) ?? null;
    },

    async savePlan(input: SaveOrderPlanInput) {
      const existing = findById(input.organizationId, input.orderId);
      if (!existing) return null;
      const updated: OrderRecord = {
        ...existing,
        fulfillmentPlan: input.plan,
        updatedAt: input.plan.groups.at(-1) ? existing.updatedAt : existing.updatedAt,
      };
      orders.set(updated.id, updated);
      return updated;
    },

    async findShipmentByTracking(
      trackingNumber: string,
    ): Promise<TrackedShipment | null> {
      for (const shipment of shipments.values()) {
        if (shipment.trackingNumber !== trackingNumber) continue;
        const order = orders.get(shipment.orderId);
        if (!order) continue;
        return {
          organizationId: order.organizationId,
          orderId: order.id,
          shipment,
        };
      }
      return null;
    },
  };
}

export function createFakeWarehouseRepository(): WarehouseRepository & {
  readonly warehouses: Map<string, WarehouseRecord>;
} {
  const warehouses = new Map<string, WarehouseRecord>();
  let sequence = 0;

  return {
    warehouses,
    async create(input: CreateWarehouseInput) {
      sequence += 1;
      const now = new Date(0).toISOString();
      const warehouse: WarehouseRecord = {
        id: `warehouse_${sequence}`,
        organizationId: input.organizationId,
        name: input.name,
        address: input.address,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      warehouses.set(warehouse.id, warehouse);
      return warehouse;
    },
    async list(organizationId) {
      return [...warehouses.values()].filter(
        (warehouse) => warehouse.organizationId === organizationId,
      );
    },
    async findById(organizationId, warehouseId) {
      const warehouse = warehouses.get(warehouseId);
      return warehouse && warehouse.organizationId === organizationId
        ? warehouse
        : null;
    },
  };
}

export interface FakeShippingQuote {
  readonly origin: QuoteShipmentInput["origin"];
  readonly destination: QuoteShipmentInput["destination"];
}

export function createFakeShippingProvider(
  rates: readonly ShippingRateRecord[] = [],
  overrides: Partial<ShippingProvider> = {},
): ShippingProvider & {
  readonly quotes: FakeShippingQuote[];
  readonly purchased: PurchaseLabelInput[];
  readonly tracked: FetchTrackingInput[];
} {
  const quotes: FakeShippingQuote[] = [];
  const purchased: PurchaseLabelInput[] = [];
  const tracked: FetchTrackingInput[] = [];
  let purchaseSequence = 0;

  const base: ShippingProvider = {
    async quote(input) {
      quotes.push({
        origin: input.origin,
        destination: input.destination,
      });
      return rates;
    },
    async purchaseLabel(input) {
      purchased.push(input);
      purchaseSequence += 1;
      return {
        trackingNumber: `TRACK_${purchaseSequence}`,
        trackingUrl: `https://labels.example/${purchaseSequence}.pdf`,
      };
    },
    async fetchTracking(input) {
      tracked.push(input);
      return "in_transit" as TrackingStatus;
    },
  };
  return Object.assign(base, overrides, { quotes, purchased, tracked });
}

export function createFakeNotificationSender(): NotificationSender & {
  readonly sent: SendNotificationInput[];
} {
  const sent: SendNotificationInput[] = [];
  return {
    sent,
    async send(input) {
      sent.push(input);
    },
  };
}

export function createFakeExceptionRepository(): ExceptionRepository & {
  readonly exceptions: Map<string, OrderExceptionRecord>;
} {
  const exceptions = new Map<string, OrderExceptionRecord>();
  let n = 0;

  return {
    exceptions,
    async create(input) {
      n += 1;
      const exception: OrderExceptionRecord = {
        id: `exception_${n}`,
        organizationId: input.organizationId,
        orderId: input.orderId,
        type: input.type,
        status: "open",
        message: input.message,
        details: input.details,
        resolutionNote: null,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      };
      exceptions.set(exception.id, exception);
      return exception;
    },
    async list(organizationId, query: ListExceptionsQuery) {
      const all = [...exceptions.values()].filter(
        (exception) =>
          exception.organizationId === organizationId &&
          (query.status === undefined || exception.status === query.status),
      );
      const items = all.slice(query.offset, query.offset + query.limit);
      return {
        items,
        nextOffset:
          query.offset + items.length < all.length
            ? query.offset + items.length
            : null,
      };
    },
    async resolve(input: ResolveExceptionInput) {
      const existing = exceptions.get(input.exceptionId);
      if (!existing || existing.organizationId !== input.organizationId) {
        return null;
      }
      const updated: OrderExceptionRecord = {
        ...existing,
        status: input.status,
        resolutionNote: input.note,
        resolvedBy: input.actor,
        resolvedAt: input.at,
        updatedAt: input.at,
      };
      exceptions.set(updated.id, updated);
      return updated;
    },
  };
}

export function createFakeWmsEventRepository(): WmsEventRepository & {
  readonly claimed: Set<string>;
} {
  const claimed = new Set<string>();
  let n = 0;
  return {
    claimed,
    async claim(input: ClaimWmsEventInput): Promise<ClaimWmsEventResult> {
      const key = `${input.organizationId}:${input.eventId}`;
      if (claimed.has(key)) return { kind: "duplicate" };
      claimed.add(key);
      n += 1;
      return { kind: "claimed", id: `wms_event_${n}` };
    },
    async markProcessed() {},
    async markFailed() {},
  };
}

export function createFakeWebhookEventRepository(): WebhookEventRepository & {
  readonly claimed: Set<string>;
} {
  const claimed = new Set<string>();
  let n = 0;
  return {
    claimed,
    async claim(input: ClaimWebhookInput): Promise<ClaimWebhookResult> {
      const key = `${input.scope.organizationId}:${input.scope.provider}:${input.scope.externalId}:${input.deliveryId}`;
      if (claimed.has(key)) return { kind: "duplicate" };
      claimed.add(key);
      n += 1;
      return { kind: "claimed", id: `event_${n}` };
    },
    async markProcessed() {},
    async markFailed() {},
  };
}

export function createFakeWms(
  overrides: Partial<WarehouseManagementSystem> = {},
): WarehouseManagementSystem & {
  readonly submitted: SubmitOrderToWmsInput[];
  readonly cancelled: CancelOrderAtWmsInput[];
  readonly availability: WmsAvailabilityInput[];
  readonly stock: Map<string, Map<string, number>>;
  readonly defaultStock: number;
} {
  const submitted: SubmitOrderToWmsInput[] = [];
  const cancelled: CancelOrderAtWmsInput[] = [];
  const availabilityInputs: WmsAvailabilityInput[] = [];
  const stock = new Map<string, Map<string, number>>();
  const defaultStock = 10;

  const base: WarehouseManagementSystem = {
    async submitOrder(input) {
      submitted.push(input);
      return {
        kind: "submitted",
        wmsOrderId: `wms_${input.order.id}`,
        submittedAt: new Date().toISOString(),
      };
    },
    async cancelOrder(input) {
      cancelled.push(input);
      return { kind: "cancelled" };
    },
    async fetchAvailability(input) {
      availabilityInputs.push(input);
      const warehouseStock = stock.get(input.warehouseId);
      const available: Record<string, number> = {};
      for (const sku of input.skus) {
        available[sku] = warehouseStock?.get(sku) ?? defaultStock;
      }
      return { warehouseId: input.warehouseId, available };
    },
  };
  return Object.assign(base, overrides, {
    submitted,
    cancelled,
    availability: availabilityInputs,
    stock,
    defaultStock,
  });
}
