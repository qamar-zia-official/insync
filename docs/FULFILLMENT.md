# Fulfillment V1

This document describes the implemented order-fulfillment slice. Inventory projections, manual
level adjustment, and provider sync were removed when the product pivoted to fulfillment.

## Lifecycle

```
received ──► submitted ──► accepted ──► picking ──► packed ──► shipped ──► delivered
    │             │            │           │          │
    └─────────────┴────────────┴───────────┴──────────┴────► cancelled / failed
```

- `received`: persisted, not yet sent to a WMS.
- `submitted`: accepted by the WMS and assigned a `wmsOrderId`.
- `accepted`, `picking`, `packed`, `shipped`, `delivered`: driven by WMS events.
- `cancelled`: cancelled by an operator or source-channel webhook.
- `failed`: WMS rejected or submission failed.

`shipped` and `delivered` also upsert a row in `shipments`. A shipment can carry carrier,
service, tracking number, tracking URL, and shipped/delivered timestamps. The number of
fulfillment groups is not assumed to equal the number of shipments; V1 stores one shipment per
order as an initial simplification.

## Allocation and shipping

When an order is ingested (or `POST /v1/orders/:orderId/allocate` is called), the allocation
engine:

1. Lists the organization's active warehouses.
2. Queries stock availability for every ordered SKU through the WMS port.
3. Computes driving distances from each warehouse to the destination (Mapbox, optional).
4. Produces candidates: every single warehouse that can fulfill the whole order, plus one greedy
   nearest-first split when no single warehouse suffices.
5. Selects a plan: fewest groups, then lowest total distance, and persists it as the order's
   fulfillment plan. Submission then sends each group to the WMS as its own WMS order.

Warehouses are managed per organization:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/organizations/:organizationId/warehouses` | Register a warehouse with a shipping address |
| `GET` | `/v1/organizations/:organizationId/warehouses` | List warehouses |

Shipping preferences: `cheapest`, `fastest`, or `balanced` (cost + $10/day heuristic). The
preference is set per intake request and stored on the order. When the WMS reports `packed`, the
system quotes rates through **Shippo**, selects a rate by preference, purchases the label, and
stores the shipment as `label_created` with tracking details.

Tracking: `POST /v1/webhooks/shippo` receives Shippo tracking notifications. Shippo does not
sign its webhooks, so the payload is only used to identify the tracking number — the shipment
status is always re-fetched from the Shippo API before any state change. A `DELIVERED` track
moves the order from `shipped` to `delivered`; a `FAILURE` track marks the shipment `exception`.

Notifications: on label creation, WMS `shipped`, and `delivered`, an email is sent through
**Resend** to `NOTIFY_EMAIL` (when configured).

## Operator API

All routes under `/v1` except webhooks require `Authorization: Bearer $OPERATOR_API_TOKEN`.
In development, a missing `OPERATOR_API_TOKEN` authenticates requests as `dev`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/orders` | Ingest one or more orders and optionally submit to the WMS |
| `GET` | `/v1/orders` | List orders for `organizationId`, optional `status` |
| `GET` | `/v1/orders/:orderId` | Order detail with events and shipment |
| `POST` | `/v1/orders/:orderId/allocate` | (Re-)allocate a `received` order to warehouses |
| `POST` | `/v1/orders/:orderId/submit` | Retry submission for a `received` order |
| `POST` | `/v1/orders/:orderId/cancel` | Cancel locally and at the WMS when submitted |
| `GET` | `/v1/exceptions` | List exceptions for `organizationId`, optional `status` |
| `POST` | `/v1/exceptions/:exceptionId/resolve` | Resolve or dismiss an open exception |

### Intake body

```json
{
  "organizationId": "00000000-0000-4000-8000-000000000001",
  "source": "api",
  "channelId": null,
  "submitToWms": true,
  "warehouseId": null,
  "orders": [
    {
      "externalOrderId": "order-1001",
      "customerName": "Ada Lovelace",
      "customerEmail": "ada@example.com",
      "shippingAddress": {
        "name": "Ada Lovelace",
        "line1": "1 Analytical Engine Way",
        "line2": null,
        "city": "London",
        "region": null,
        "postalCode": "N1 1AA",
        "countryCode": "GB",
        "phone": null,
        "email": null
      },
      "currency": "GBP",
      "totalAmountCents": 12050,
      "warehouseId": null,
      "items": [
        {
          "sku": "PUNCH-1",
          "title": "Punch card",
          "quantity": 2,
          "unitPriceCents": 6025
        }
      ]
    }
  ]
}
```

Response:

```json
{
  "data": {
    "results": [
      {
        "kind": "created",
        "order": {},
        "submission": { "kind": "submitted", "wmsOrderId": "wms_…", "message": null }
      }
    ]
  }
}
```

A duplicate `(organizationId, source, externalOrderId)` returns `kind: "duplicate"` and does not
create a second order. If it is already submitted, the submission result is `skipped`.

## Webhooks

| Path | Authentication | Event shape |
| --- | --- | --- |
| `POST /v1/webhooks/shopify` | `X-Shopify-Hmac-SHA256` HMAC-SHA256 base64 | Order topics from Shopify |
| `POST /v1/webhooks/tiktok` | `Authorization` HMAC-SHA256 hex of `appKey + rawBody` | TikTok type `1` order status changes |
| `POST /v1/webhooks/wms` | `X-WMS-Signature` HMAC-SHA256 hex of raw body | `WmsEventPayloadSchema` |
| `POST /v1/webhooks/shippo` | none (untrusted; verified by API re-fetch) | Shippo tracking notifications |

Webhook claims:

- Shopify/TikTok: `(channel_id, delivery_id)` in `webhook_events`.
- WMS: `(organization_id, event_id)` in `wms_events`.

Duplicate deliveries are acknowledged as `duplicate` without repeating work.

### WMS payloads

Every event requires `eventId`, `organizationId`, `orderId`, `occurredAt`, and `type`. Optional
`wmsOrderId` may accompany any event.

| `type` | Additional fields |
| --- | --- |
| `accepted`, `picking`, `packed` | none |
| `shipped` | `carrier`, `service`, `trackingNumber`, `trackingUrl` |
| `delivered` | none |
| `cancelled`, `failed` | `reason` |

Invalid transitions open an `invalid_transition` exception and are acknowledged as `ignored` so
the WMS does not retry forever.

## Exceptions

Types: `wms_rejected`, `wms_failed`, `wms_event_invalid`, `invalid_transition`,
`cancellation_failed`, `unknown_order`.

Statuses: `open`, `resolved`, `dismissed`. Only open exceptions can be resolved. Resolving an
already-terminal exception returns `not_found` from the current repository update.

## Database

- `orders`: unique `(organization_id, source, external_order_id)`; lifecycle timestamps;
  `warehouse_id`, `wms_order_id`, `shipping_preference`, and `fulfillment_plan`.
- `warehouses`: per-organization fulfillment locations with shipping addresses.
- `order_items`: order line snapshots.
- `order_events`: append-only status/audit history.
- `shipments`: unique `order_id`; carrier/tracking/status.
- `order_exceptions`: organization-scoped operational queue.
- `wms_events`: idempotency claims for WMS deliveries.
- `webhook_events`: idempotency claims for Shopify/TikTok deliveries.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_WEBHOOK_SECRET` | yes | Shopify OAuth and webhook verification |
| `TIKTOK_APP_KEY`, `TIKTOK_APP_SECRET`, `TIKTOK_SERVICE_ID` | no | TikTok Shop OAuth/webhooks |
| `WMS_WEBHOOK_SECRET` | yes | WMS webhook HMAC verification |
| `WMS_WAREHOUSE_ID` | no | Default warehouse, default `mock-warehouse` |
| `SHIPPO_API_TOKEN` | no | Shippo shipping rates/labels/tracking |
| `MAPBOX_ACCESS_TOKEN` | no | Mapbox geocoding + driving distances |
| `RESEND_API_KEY`, `NOTIFY_EMAIL`, `NOTIFY_FROM_EMAIL` | no | Email notifications |
| `OPERATOR_API_TOKEN` | production | Bearer token for operator routes |

## Deferred

Human approval for expensive or ambiguous fulfillment decisions and AI-assisted policy ranking
are not implemented. Returns remain future scope. The mock WMS is in-memory and intended for
local development and tests; replace it through the `WarehouseManagementSystem` port when a real
provider is integrated.
