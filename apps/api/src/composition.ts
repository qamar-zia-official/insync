import type { WarehouseRepository } from "@repo/application/v1";
import {
  createAllocateOrder,
  createApplyOrderWebhook,
  createApplyTrackingUpdate,
  createApplyTrackingWebhook,
  createApplyWmsEvent,
  createCancelOrder,
  createClaimPendingInstall,
  createCompletePendingInstall,
  createConnectChannel,
  createCreateOrganization,
  createCreatePendingInstall,
  createFailPendingInstall,
  createGetChannel,
  createGetOrder,
  createGetOrganization,
  createIngestOrders,
  createListChannels,
  createListExceptions,
  createListOrders,
  createListOrganizations,
  createResolveException,
  createSelectShipment,
  createSubmitOrder,
  type AllocateOrder,
  type ApplyOrderWebhook,
  type ApplyTrackingUpdate,
  type ApplyTrackingWebhook,
  type ApplyWmsEvent,
  type CancelOrder,
  type ClaimPendingInstall,
  type CompletePendingInstall,
  type ConnectChannel,
  type CreateOrganization,
  type CreatePendingInstall,
  type FailPendingInstall,
  type GetChannel,
  type GetOrder,
  type GetOrganization,
  type DistanceService,
  type IngestOrders,
  type ListChannels,
  type ListExceptions,
  type ListOrders,
  type ListOrganizations,
  type Logger,
  type NotificationSender,
  type OrderWebhookConnector,
  type ResolveException,
  type SelectShipment,
  type ShippingProvider,
  type SubmitOrder,
} from "@repo/application/v1";
import {
  createChannelRepository,
  createDatabase,
  createExceptionRepository,
  createOrderRepository,
  createWarehouseRepository,
  createOrganizationRepository,
  createPendingInstallRepository,
  createWebhookEventRepository,
  createWmsEventRepository,
} from "@repo/db";
import {
  createShopifyOAuthConnector,
  createShopifyWebhookConnector,
  type ShopifyOAuthConnector,
} from "@repo/integrations/shopify/v1";
import {
  createTikTokShopOAuthConnector,
  createTikTokShopRuntime,
  createTikTokShopWebhookConnector,
  type TikTokShopOAuthConnector,
} from "@repo/integrations/tiktok-shop/v1";
import {
  createMockWms,
  createWmsWebhookVerifier,
  type WmsWebhookVerifier,
} from "@repo/integrations/wms/v1";
import {
  createMapboxDistanceService,
  createMapboxRuntime,
} from "@repo/integrations/mapbox/v1";
import {
  createResendNotificationSender,
  createResendRuntime,
} from "@repo/integrations/resend/v1";
import { createNoopNotificationSender } from "@repo/integrations/resend/v1";
import {
  createShippoRuntime,
  createShippoShippingProvider,
} from "@repo/integrations/shippo/v1";
import { systemClock } from "./lib/adapters";
import type { Env } from "./env";

export interface Container {
  readonly env: Env;
  readonly logger: Logger;
  readonly shopifyOAuth: ShopifyOAuthConnector;
  readonly shopifyWebhooks: OrderWebhookConnector;
  readonly tiktokOAuth: TikTokShopOAuthConnector | null;
  readonly tiktokWebhooks: OrderWebhookConnector | null;
  readonly wmsWebhooks: WmsWebhookVerifier;
  readonly shipping: ShippingProvider | null;
  readonly distances: DistanceService | null;
  readonly notifications: NotificationSender;
  readonly warehouses: WarehouseRepository;
  readonly useCases: {
    readonly createPendingInstall: CreatePendingInstall;
    readonly claimPendingInstall: ClaimPendingInstall;
    readonly completePendingInstall: CompletePendingInstall;
    readonly failPendingInstall: FailPendingInstall;
    readonly connectChannel: ConnectChannel;
    readonly ingestOrders: IngestOrders;
    readonly submitOrder: SubmitOrder;
    readonly cancelOrder: CancelOrder;
    readonly applyWmsEvent: ApplyWmsEvent;
    readonly applyOrderWebhook: ApplyOrderWebhook;
    readonly applyTrackingUpdate: ApplyTrackingUpdate;
    readonly applyTrackingWebhook: ApplyTrackingWebhook;
    readonly allocateOrder: AllocateOrder;
    readonly selectShipment: SelectShipment;
    readonly listOrders: ListOrders;
    readonly getOrder: GetOrder;
    readonly listExceptions: ListExceptions;
    readonly resolveException: ResolveException;
    readonly listOrganizations: ListOrganizations;
    readonly createOrganization: CreateOrganization;
    readonly getOrganization: GetOrganization;
    readonly listChannels: ListChannels;
    readonly getChannel: GetChannel;
  };
}

export function createContainer(env: Env, logger: Logger): Container {
  const db = createDatabase(env.DATABASE_URL);

  const organizations = createOrganizationRepository(db);
  const pendingInstalls = createPendingInstallRepository(db);
  const channels = createChannelRepository(db);
  const orders = createOrderRepository(db);
  const exceptions = createExceptionRepository(db);
  const wmsEvents = createWmsEventRepository(db);
  const webhookEvents = createWebhookEventRepository(db);

  const warehouses = createWarehouseRepository(db);
  const wms = createMockWms();

  const tiktokRuntime =
    env.TIKTOK_APP_KEY && env.TIKTOK_APP_SECRET
      ? createTikTokShopRuntime(env.TIKTOK_APP_KEY, env.TIKTOK_APP_SECRET)
      : null;

  const shipping: ShippingProvider | null = env.SHIPPO_API_TOKEN
    ? createShippoShippingProvider(createShippoRuntime(env.SHIPPO_API_TOKEN))
    : null;
  const distances: DistanceService | null = env.MAPBOX_ACCESS_TOKEN
    ? createMapboxDistanceService(createMapboxRuntime(env.MAPBOX_ACCESS_TOKEN))
    : null;

  const notifyEmail =
    env.RESEND_API_KEY && env.NOTIFY_EMAIL ? env.NOTIFY_EMAIL : null;
  const notifications: NotificationSender =
    env.RESEND_API_KEY && env.NOTIFY_EMAIL
      ? createResendNotificationSender(
          createResendRuntime(
            env.RESEND_API_KEY,
            env.NOTIFY_FROM_EMAIL ?? "onboarding@resend.dev",
            env.NOTIFY_EMAIL,
          ),
        )
      : createNoopNotificationSender(logger);

  const allocateOrder = createAllocateOrder({
    orders,
    warehouses,
    wms,
    distances,
    clock: systemClock,
    logger,
  });
  const selectShipment = createSelectShipment({
    orders,
    warehouses,
    shipping,
    notifications,
    notifyEmail,
    clock: systemClock,
    logger,
    preferenceWeightPerDayCents: 1_000,
  });
  const applyTrackingUpdate = createApplyTrackingUpdate({
    orders,
    shipping,
    notifications,
    notifyEmail,
    clock: systemClock,
    logger,
  });
  const applyTrackingWebhook = createApplyTrackingWebhook({
    orders,
    applyTrackingUpdate,
    clock: systemClock,
    logger,
  });

  const submitOrder = createSubmitOrder({
    orders,
    exceptions,
    wms,
    clock: systemClock,
    logger,
    defaultWarehouseId: env.WMS_WAREHOUSE_ID,
  });
  const cancelOrder = createCancelOrder({
    orders,
    exceptions,
    wms,
    clock: systemClock,
    logger,
  });
  const ingestOrders = createIngestOrders({
    organizations,
    orders,
    exceptions,
    warehouses,
    wms,
    distances,
    allocateOrder,
    submitOrder,
    clock: systemClock,
    logger,
    defaultWarehouseId: env.WMS_WAREHOUSE_ID,
  });

  return {
    env,
    logger,
    shopifyOAuth: createShopifyOAuthConnector({
      apiKey: env.SHOPIFY_CLIENT_ID,
      apiSecretKey: env.SHOPIFY_CLIENT_SECRET,
      appHost: env.SHOPIFY_APP_HOST,
    }),
    shopifyWebhooks: createShopifyWebhookConnector({
      webhookSecret: env.SHOPIFY_WEBHOOK_SECRET,
    }),
    tiktokOAuth:
      tiktokRuntime && env.TIKTOK_SERVICE_ID
        ? createTikTokShopOAuthConnector({
            runtime: tiktokRuntime,
            serviceId: env.TIKTOK_SERVICE_ID,
          })
        : null,
    tiktokWebhooks: tiktokRuntime
      ? createTikTokShopWebhookConnector({
          appKey: tiktokRuntime.appKey,
          appSecret: tiktokRuntime.appSecret,
          now: tiktokRuntime.now,
        })
      : null,
    wmsWebhooks: createWmsWebhookVerifier({
      secret: env.WMS_WEBHOOK_SECRET,
    }),
    shipping,
    distances,
    notifications,
    warehouses,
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
      ingestOrders,
      submitOrder,
      cancelOrder,
      applyWmsEvent: createApplyWmsEvent({
        orders,
        exceptions,
        wmsEvents,
        selectShipment,
        notifications,
        notifyEmail,
        clock: systemClock,
        logger,
      }),
      applyOrderWebhook: createApplyOrderWebhook({
        channels,
        orders,
        exceptions,
        webhookEvents,
        ingestOrders,
        cancelOrder,
        clock: systemClock,
        logger,
      }),
      applyTrackingUpdate,
      applyTrackingWebhook,
      allocateOrder,
      selectShipment,
      listOrders: createListOrders({ orders }),
      getOrder: createGetOrder({ orders }),
      listExceptions: createListExceptions({ exceptions }),
      resolveException: createResolveException({
        exceptions,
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
    },
  };
}
