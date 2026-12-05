import type {
  InventoryLevelRecord,
  InventorySnapshot,
  InventorySummary,
  LocationRecord,
  ProductRecord,
  ProductVariantRecord,
  ChannelCredentials,
  ChannelRecord,
  ChannelScope,
  OrganizationRecord,
  PendingInstallRecord,
  SyncCounts,
  SyncRunRecord,
} from "@repo/domain";
import { summarizeInventory } from "@repo/domain";
import type { Clock } from "../v1/ports/clock.port";
import type { IdGenerator } from "../v1/ports/id-generator.port";
import type {
  ApplyLevelInput,
  InventoryRepository,
  Page,
  PageInput,
  ReplaceSnapshotInput,
  UpdateLevelInput,
  UpdateLevelResult,
  VariantPatch,
} from "../v1/ports/inventory.repository.port";
import type {
  InventorySource,
  InventorySourceRegistry,
  ProviderInventoryLevelPage,
  ProviderLocationPage,
  ProviderPageInput,
  ProviderProductPage,
  SetAvailableLevelInput,
} from "../v1/ports/inventory-source.port";
import type { LogFields, Logger } from "../v1/ports/logger.port";
import type { ChannelRepository } from "../v1/ports/channel.repository.port";
import type { OrganizationRepository } from "../v1/ports/organization.repository.port";
import type { PendingInstallRepository } from "../v1/ports/pending-install.repository.port";
import type {
  FinishSyncRunInput,
  StartSyncRunInput,
  SyncRunPage,
  SyncRunRepository,
} from "../v1/ports/sync-run.repository.port";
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
          candidate.externalId === input.externalId &&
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

export function createFakeSyncRunRepository(): SyncRunRepository & {
  readonly runs: SyncRunRecord[];
} {
  const runs: SyncRunRecord[] = [];
  let n = 0;

  return {
    runs,
    async start(input: StartSyncRunInput) {
      n += 1;
      const run: SyncRunRecord = {
        id: `run_${n}`,
        channelId: `channel_${input.scope.provider}:${input.scope.externalId}`,
        provider: input.scope.provider,
        trigger: input.trigger,
        status: "running",
        counts: { products: 0, variants: 0, locations: 0, levels: 0 },
        error: null,
        startedAt: input.startedAt,
        finishedAt: null,
      };
      runs.push(run);
      return run;
    },
    async finish(input: FinishSyncRunInput) {
      const index = runs.findIndex((run) => run.id === input.runId);
      if (index < 0) throw new Error("run not found");
      const finished: SyncRunRecord = {
        ...runs[index]!,
        status: input.status,
        counts: input.counts,
        error: input.error,
        finishedAt: input.finishedAt,
      };
      runs[index] = finished;
      return finished;
    },
    async list(scope, page): Promise<SyncRunPage> {
      void scope;
      const items = runs.slice(page.offset, page.offset + page.limit);
      const nextOffset =
        page.offset + items.length < runs.length
          ? page.offset + items.length
          : null;
      return { items, nextOffset };
    },
    async find(_scope, runId) {
      return runs.find((run) => run.id === runId) ?? null;
    },
  };
}

const levelKey = (inventoryItem: string, location: string): string =>
  `${inventoryItem}:${location}`;

export function createFakeInventoryRepository(): InventoryRepository & {
  readonly products: Map<string, ProductRecord>;
  readonly locations: Map<string, LocationRecord>;
  readonly levels: Map<string, InventoryLevelRecord>;
} {
  const products = new Map<string, ProductRecord>();
  const locations = new Map<string, LocationRecord>();
  const levels = new Map<string, InventoryLevelRecord>();
  const inventoryItemToVariant = new Map<string, string>();
  let ids = 0;
  const nextId = (prefix: string): string => {
    ids += 1;
    return `${prefix}_${ids}`;
  };

  const saveProduct = (
    product: Omit<ProductRecord, "id" | "variants"> & {
      variants: readonly Omit<ProductVariantRecord, "id" | "productId">[];
    },
  ): void => {
    const id = nextId("product");
    const variants: ProductVariantRecord[] = product.variants.map((variant) => {
      const variantId = nextId("variant");
      if (variant.inventoryItemExternalId) {
        inventoryItemToVariant.set(
          variant.inventoryItemExternalId,
          variantId,
        );
      }
      return { ...variant, id: variantId, productId: id };
    });
    products.set(product.externalId, { ...product, id, variants });
  };

  const pageOf = <T>(items: readonly T[], page: PageInput): Page<T> => {
    const slice = items.slice(page.offset, page.offset + page.limit);
    return {
      items: slice,
      nextOffset:
        page.offset + slice.length < items.length
          ? page.offset + slice.length
          : null,
    };
  };

  return {
    products,
    locations,
    levels,

    async replaceSnapshot(input: ReplaceSnapshotInput): Promise<SyncCounts> {
      products.clear();
      locations.clear();
      levels.clear();
      inventoryItemToVariant.clear();

      for (const product of input.snapshot.products) {
        saveProduct(product);
      }
      for (const location of input.snapshot.locations) {
        locations.set(location.externalId, {
          id: nextId("location"),
          externalId: location.externalId,
          name: location.name,
          isActive: location.isActive,
        });
      }
      for (const level of input.snapshot.levels) {
        levels.set(levelKey(level.inventoryItemExternalId, level.locationExternalId), {
          id: nextId("level"),
          variantExternalId:
            inventoryItemToVariant.get(level.inventoryItemExternalId) ?? null,
          inventoryItemExternalId: level.inventoryItemExternalId,
          locationExternalId: level.locationExternalId,
          available: level.available,
          providerUpdatedAt: level.updatedAt,
          syncedAt: `synced_${input.syncRunId}`,
        });
      }

      return {
        products: products.size,
        variants: [...products.values()].reduce(
          (total, product) => total + product.variants.length,
          0,
        ),
        locations: locations.size,
        levels: levels.size,
      };
    },

    async listProducts(_scope, page) {
      return pageOf([...products.values()], page);
    },
    async listLocations() {
      return [...locations.values()];
    },
    async listLevels(_scope, page) {
      const all = [...levels.values()].filter(
        (level) =>
          !page.locationExternalId ||
          level.locationExternalId === page.locationExternalId,
      );
      return pageOf(all, page);
    },
    async findLevel(_scope, levelId) {
      return (
        [...levels.values()].find((level) => level.id === levelId) ?? null
      );
    },

    async updateLevel(input: UpdateLevelInput): Promise<UpdateLevelResult | null> {
      const previous = [...levels.values()].find(
        (level) => level.id === input.levelId,
      );
      if (!previous) return null;
      const updated: InventoryLevelRecord = {
        ...previous,
        available: input.available,
        syncedAt: new Date(0).toISOString(),
      };
      levels.set(
        levelKey(updated.inventoryItemExternalId, updated.locationExternalId),
        updated,
      );
      return { previous, level: updated };
    },

    async applyLevel(input: ApplyLevelInput) {
      const key = levelKey(
        input.inventoryItemExternalId,
        input.locationExternalId,
      );
      const existing = levels.get(key);
      const level: InventoryLevelRecord = {
        id: existing?.id ?? nextId("level"),
        variantExternalId:
          inventoryItemToVariant.get(input.inventoryItemExternalId) ??
          existing?.variantExternalId ??
          null,
        inventoryItemExternalId: input.inventoryItemExternalId,
        locationExternalId: input.locationExternalId,
        available: input.available,
        providerUpdatedAt: input.providerUpdatedAt,
        syncedAt: new Date(0).toISOString(),
      };
      levels.set(key, level);
      return level;
    },

    async deleteLevel(_scope, inventoryItem, location) {
      levels.delete(levelKey(inventoryItem, location));
    },

    async upsertProduct(_scope, product) {
      saveProduct(product);
    },
    async deleteProduct(_scope, productExternalId) {
      products.delete(productExternalId);
    },
    async updateVariantByInventoryItem(_scope, inventoryItem, patch) {
      for (const product of products.values()) {
        const variants = product.variants.map((variant) =>
          variant.inventoryItemExternalId === inventoryItem
            ? applyPatch(variant, patch)
            : variant,
        );
        products.set(product.externalId, { ...product, variants });
      }
    },
    async upsertLocation(_scope, location) {
      const existing = locations.get(location.externalId);
      locations.set(location.externalId, {
        id: existing?.id ?? nextId("location"),
        externalId: location.externalId,
        name: location.name,
        isActive: location.isActive,
      });
    },
    async deleteLocation(_scope, locationExternalId) {
      locations.delete(locationExternalId);
    },
    async summarize(_scope, threshold): Promise<InventorySummary> {
      return summarizeInventory(
        {
          products: products.size,
          variants: [...products.values()].reduce(
            (total, product) => total + product.variants.length,
            0,
          ),
          locations: locations.size,
          levels: [...levels.values()],
        },
        threshold,
      );
    },
  };
}

function applyPatch(
  variant: ProductVariantRecord,
  patch: VariantPatch,
): ProductVariantRecord {
  return {
    ...variant,
    sku: patch.sku === undefined ? variant.sku : patch.sku,
    tracked: patch.tracked === undefined ? variant.tracked : patch.tracked,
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
    async markProcessed() {
      // no-op
    },
    async markFailed() {
      // no-op
    },
  };
}

export function createFakeInventorySource(
  snapshot: InventorySnapshot,
): InventorySource & {
  readonly written: SetAvailableLevelInput[];
} {
  const written: SetAvailableLevelInput[] = [];
  function page<T>(
    values: readonly T[],
    input: ProviderPageInput,
  ): { items: readonly T[]; nextCursor: string | null } {
    const start = input.cursor ? Number.parseInt(input.cursor, 10) : 0;
    const safeStart = Number.isFinite(start) && start >= 0 ? start : 0;
    const end = safeStart + input.limit;
    return {
      items: values.slice(safeStart, end),
      nextCursor: end < values.length ? String(end) : null,
    };
  }

  return {
    written,
    async fetchSnapshot() {
      return snapshot;
    },
    async fetchProductsPage(
      input: ProviderPageInput,
    ): Promise<ProviderProductPage> {
      return page(snapshot.products, input);
    },
    async fetchLocationsPage(
      input: ProviderPageInput,
    ): Promise<ProviderLocationPage> {
      return page(snapshot.locations, input);
    },
    async fetchInventoryLevelsPage(
      input: ProviderPageInput,
    ): Promise<ProviderInventoryLevelPage> {
      return page(snapshot.levels, input);
    },
    async setAvailableLevel(input) {
      written.push(input);
    },
  };
}

export function createFakeInventorySourceRegistry(
  sources: Partial<Record<string, InventorySource>>,
): InventorySourceRegistry {
  return {
    get(provider) {
      const source = sources[provider];
      if (!source) throw new Error(`No fake source for ${provider}`);
      return source;
    },
  };
}
