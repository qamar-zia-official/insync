import {
  createAdjustInventoryLevel,
  createApplyInventoryWebhook,
  createClaimPendingInstall,
  createCompletePendingInstall,
  createConnectChannel,
  createCreateOrganization,
  createCreatePendingInstall,
  createFailPendingInstall,
  createGetChannel,
  createGetOrganization,
  createInventorySummary,
  createListChannels,
  createListLevels,
  createListLocations,
  createListOrganizations,
  createListProducts,
  createListSyncRuns,
  createSyncInventory,
  type AdjustInventoryLevel,
  type ApplyInventoryWebhook,
  type ClaimPendingInstall,
  type CompletePendingInstall,
  type ConnectChannel,
  type CreateOrganization,
  type CreatePendingInstall,
  type FailPendingInstall,
  type GetChannel,
  type GetOrganization,
  type InventorySourceRegistry,
  type InventorySummaryQuery,
  type ListChannels,
  type ListLevels,
  type ListLocations,
  type ListOrganizations,
  type ListProducts,
  type ListSyncRuns,
  type Logger,
  type SyncInventory,
  type InventoryWebhookConnector,
} from "@repo/application/v1";
import {
  createChannelRepository,
  createDatabase,
  createInventoryRepository,
  createOrganizationRepository,
  createPendingInstallRepository,
  createSyncRunRepository,
  createWebhookEventRepository,
} from "@repo/db";
import { AppError } from "@repo/domain";
import {
  createShopifyInventorySource,
  createShopifyOAuthConnector,
  createShopifyWebhookConnector,
  type ShopifyCredentialsResolver,
  type ShopifyOAuthConnector,
} from "@repo/integrations/shopify/v1";
import { systemClock } from "./lib/adapters";
import type { Env } from "./env";

export interface Container {
  readonly env: Env;
  readonly logger: Logger;
  readonly sources: InventorySourceRegistry;
  readonly shopifyOAuth: ShopifyOAuthConnector;
  readonly shopifyWebhooks: InventoryWebhookConnector;
  readonly useCases: {
    readonly createPendingInstall: CreatePendingInstall;
    readonly claimPendingInstall: ClaimPendingInstall;
    readonly completePendingInstall: CompletePendingInstall;
    readonly failPendingInstall: FailPendingInstall;
    readonly connectChannel: ConnectChannel;
    readonly syncInventory: SyncInventory;
    readonly applyInventoryWebhook: ApplyInventoryWebhook;
    readonly adjustInventoryLevel: AdjustInventoryLevel;
    readonly listOrganizations: ListOrganizations;
    readonly createOrganization: CreateOrganization;
    readonly getOrganization: GetOrganization;
    readonly listChannels: ListChannels;
    readonly getChannel: GetChannel;
    readonly listProducts: ListProducts;
    readonly listLocations: ListLocations;
    readonly listLevels: ListLevels;
    readonly inventorySummary: InventorySummaryQuery;
    readonly listSyncRuns: ListSyncRuns;
  };
}

export function createContainer(env: Env, logger: Logger): Container {
  const db = createDatabase(env.DATABASE_URL);

  const organizations = createOrganizationRepository(db);
  const pendingInstalls = createPendingInstallRepository(db);
  const channels = createChannelRepository(db);
  const syncRuns = createSyncRunRepository(db);
  const inventory = createInventoryRepository(db);
  const webhookEvents = createWebhookEventRepository(db);

  const credentials: ShopifyCredentialsResolver = {
    async get(scope) {
      const record = await channels.getCredentials(scope);
      if (!record) return null;
      return {
        shop: scope.externalId,
        accessToken: record.accessToken,
      };
    },
  };

  const shopifySource = createShopifyInventorySource({ credentials });
  const sources: InventorySourceRegistry = {
    get(provider) {
      if (provider === "shopify") return shopifySource;
      throw new AppError("unsupported", { context: { provider } });
    },
  };

  return {
    env,
    logger,
    sources,
    shopifyOAuth: createShopifyOAuthConnector({
      apiKey: env.SHOPIFY_CLIENT_ID,
      apiSecretKey: env.SHOPIFY_CLIENT_SECRET,
      appHost: env.SHOPIFY_APP_HOST,
    }),
    shopifyWebhooks: createShopifyWebhookConnector({
      webhookSecret: env.SHOPIFY_WEBHOOK_SECRET,
    }),
    useCases: {
      createPendingInstall: createCreatePendingInstall({
        organizations,
        pendingInstalls,
        clock: systemClock,
        logger,
      }),
      claimPendingInstall: createClaimPendingInstall({
        pendingInstalls,
        clock: systemClock,
      }),
      completePendingInstall: createCompletePendingInstall({
        pendingInstalls,
        clock: systemClock,
      }),
      failPendingInstall: createFailPendingInstall({
        pendingInstalls,
        clock: systemClock,
      }),
      connectChannel: createConnectChannel({ channels, logger }),
      syncInventory: createSyncInventory({
        channels,
        syncRuns,
        inventory,
        sources,
        clock: systemClock,
        logger,
      }),
      applyInventoryWebhook: createApplyInventoryWebhook({
        inventory,
        channels,
        webhookEvents,
        clock: systemClock,
        logger,
      }),
      adjustInventoryLevel: createAdjustInventoryLevel({
        inventory,
        channels,
        sources,
        clock: systemClock,
        logger,
      }),
      listOrganizations: createListOrganizations({ organizations }),
      createOrganization: createCreateOrganization({
        organizations,
        logger,
      }),
      getOrganization: createGetOrganization({ organizations }),
      listChannels: createListChannels({ channels }),
      getChannel: createGetChannel({ channels }),
      listProducts: createListProducts({ inventory }),
      listLocations: createListLocations({ inventory }),
      listLevels: createListLevels({ inventory }),
      inventorySummary: createInventorySummary({ inventory }),
      listSyncRuns: createListSyncRuns({ syncRuns }),
    },
  };
}
