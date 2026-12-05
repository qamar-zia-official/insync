import type {
  InventoryLevelRecord,
  InventorySummary,
  LocationRecord,
  ProductRecord,
  ProviderLocation,
  ProviderProduct,
  ChannelScope,
  SyncCounts,
} from "@repo/domain";
import {
  AppError,
  summarizeInventory,
} from "@repo/domain";
import type {
  ApplyLevelInput,
  InventoryRepository,
  Page,
  PageInput,
  ReplaceSnapshotInput,
  UpdateLevelInput,
  UpdateLevelResult,
  VariantPatch,
} from "@repo/application/v1";
import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import type { Database } from "../../client";
import {
  inventoryAdjustments,
  inventoryLevels,
  inventoryLocations,
  inventoryProducts,
  inventoryVariants,
} from "../../schema/schema";
import {
  toLevelRecord,
  toLocationRecord,
  toProductRecord,
} from "./mappers";
import { requireChannelId } from "./scope";

function parseDate(value: string | null): Date | null {
  return value ? new Date(value) : null;
}

export function createInventoryRepository(db: Database): InventoryRepository {
  async function channelIdFor(scope: ChannelScope): Promise<string> {
    const channelId = await requireChannelId(db, scope);
    if (!channelId) {
      throw new AppError("not_found", {
        context: {
          organizationId: scope.organizationId,
          provider: scope.provider,
          externalId: scope.externalId,
        },
      });
    }
    return channelId;
  }

  async function upsertLocationForChannel(
    channelId: string,
    location: ProviderLocation,
    syncRunId: string | null,
  ): Promise<string> {
    const now = new Date();
    const [row] = await db
      .insert(inventoryLocations)
      .values({
        channelId,
        externalId: location.externalId,
        name: location.name,
        isActive: location.isActive,
        lastSeenSyncRunId: syncRunId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [inventoryLocations.channelId, inventoryLocations.externalId],
        set: {
          name: location.name,
          isActive: location.isActive,
          ...(syncRunId ? { lastSeenSyncRunId: syncRunId } : {}),
          updatedAt: now,
        },
      })
      .returning({ id: inventoryLocations.id });
    if (!row) {
      throw new AppError("internal", {
        context: { operation: "inventory.location.upsert" },
      });
    }
    return row.id;
  }

  async function upsertProductForChannel(
    channelId: string,
    product: ProviderProduct,
    syncRunId: string | null,
    inventoryItemToVariant: Map<string, string>,
  ): Promise<string> {
    const now = new Date();
    const [productRow] = await db
      .insert(inventoryProducts)
      .values({
        channelId,
        externalId: product.externalId,
        title: product.title,
        status: product.status,
        providerUpdatedAt: parseDate(product.updatedAt),
        lastSeenSyncRunId: syncRunId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [inventoryProducts.channelId, inventoryProducts.externalId],
        set: {
          title: product.title,
          status: product.status,
          providerUpdatedAt: parseDate(product.updatedAt),
          ...(syncRunId ? { lastSeenSyncRunId: syncRunId } : {}),
          updatedAt: now,
        },
      })
      .returning({ id: inventoryProducts.id });
    if (!productRow) {
      throw new AppError("internal", {
        context: { operation: "inventory.product.upsert" },
      });
    }

    for (const variant of product.variants) {
      const [variantRow] = await db
        .insert(inventoryVariants)
        .values({
          channelId,
          productId: productRow.id,
          externalId: variant.externalId,
          title: variant.title,
          sku: variant.sku,
          inventoryItemExternalId: variant.inventoryItemExternalId,
          tracked: variant.tracked,
          lastSeenSyncRunId: syncRunId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [inventoryVariants.channelId, inventoryVariants.externalId],
          set: {
            productId: productRow.id,
            title: variant.title,
            sku: variant.sku,
            inventoryItemExternalId: variant.inventoryItemExternalId,
            tracked: variant.tracked,
            ...(syncRunId ? { lastSeenSyncRunId: syncRunId } : {}),
            updatedAt: now,
          },
        })
        .returning({ id: inventoryVariants.id });
      if (variantRow && variant.inventoryItemExternalId) {
        inventoryItemToVariant.set(
          variant.inventoryItemExternalId,
          variantRow.id,
        );
      }
    }

    return productRow.id;
  }

  async function findLevelRow(
    channelId: string,
    levelId: string,
  ) {
    const [row] = await db
      .select({
        level: inventoryLevels,
        locationExternalId: inventoryLocations.externalId,
        variantExternalId: inventoryVariants.externalId,
      })
      .from(inventoryLevels)
      .innerJoin(
        inventoryLocations,
        eq(inventoryLocations.id, inventoryLevels.locationId),
      )
      .leftJoin(
        inventoryVariants,
        eq(inventoryVariants.id, inventoryLevels.variantId),
      )
      .where(
        and(
          eq(inventoryLevels.id, levelId),
          eq(inventoryLevels.channelId, channelId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  return {
    async replaceSnapshot(
      input: ReplaceSnapshotInput,
    ): Promise<SyncCounts> {
      const channelId = await channelIdFor(input.scope);
      const now = new Date();
      const locationIds = new Map<string, string>();
      const inventoryItemToVariant = new Map<string, string>();

      for (const location of input.snapshot.locations) {
        const id = await upsertLocationForChannel(
          channelId,
          location,
          input.syncRunId,
        );
        locationIds.set(location.externalId, id);
      }

      let variantCount = 0;
      for (const product of input.snapshot.products) {
        variantCount += product.variants.length;
        await upsertProductForChannel(
          channelId,
          product,
          input.syncRunId,
          inventoryItemToVariant,
        );
      }

      for (const level of input.snapshot.levels) {
        const locationId = locationIds.get(level.locationExternalId);
        if (!locationId) continue;
        const variantId =
          inventoryItemToVariant.get(level.inventoryItemExternalId) ?? null;
        await db
          .insert(inventoryLevels)
          .values({
            channelId,
            variantId,
            inventoryItemExternalId: level.inventoryItemExternalId,
            locationId,
            available: level.available,
            providerUpdatedAt: parseDate(level.updatedAt),
            syncedAt: now,
            lastSeenSyncRunId: input.syncRunId,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              inventoryLevels.channelId,
              inventoryLevels.inventoryItemExternalId,
              inventoryLevels.locationId,
            ],
            set: {
              variantId,
              available: level.available,
              providerUpdatedAt: parseDate(level.updatedAt),
              syncedAt: now,
              lastSeenSyncRunId: input.syncRunId,
              updatedAt: now,
            },
          });
      }

      // Prune rows this run did not see. Deleting in dependency order avoids
      // relying on cascades for correctness of the final state.
      await db
        .delete(inventoryLevels)
        .where(
          and(
            eq(inventoryLevels.channelId, channelId),
            or(
              isNull(inventoryLevels.lastSeenSyncRunId),
              ne(inventoryLevels.lastSeenSyncRunId, input.syncRunId),
            ),
          ),
        );
      await db
        .delete(inventoryVariants)
        .where(
          and(
            eq(inventoryVariants.channelId, channelId),
            or(
              isNull(inventoryVariants.lastSeenSyncRunId),
              ne(inventoryVariants.lastSeenSyncRunId, input.syncRunId),
            ),
          ),
        );
      await db
        .delete(inventoryProducts)
        .where(
          and(
            eq(inventoryProducts.channelId, channelId),
            or(
              isNull(inventoryProducts.lastSeenSyncRunId),
              ne(inventoryProducts.lastSeenSyncRunId, input.syncRunId),
            ),
          ),
        );
      await db
        .delete(inventoryLocations)
        .where(
          and(
            eq(inventoryLocations.channelId, channelId),
            or(
              isNull(inventoryLocations.lastSeenSyncRunId),
              ne(inventoryLocations.lastSeenSyncRunId, input.syncRunId),
            ),
          ),
        );

      return {
        products: input.snapshot.products.length,
        variants: variantCount,
        locations: input.snapshot.locations.length,
        levels: input.snapshot.levels.length,
      };
    },

    async listProducts(
      scope: ChannelScope,
      page: PageInput,
    ): Promise<Page<ProductRecord>> {
      const channelId = await channelIdFor(scope);
      const productRows = await db
        .select()
        .from(inventoryProducts)
        .where(eq(inventoryProducts.channelId, channelId))
        .orderBy(asc(inventoryProducts.title))
        .limit(page.limit)
        .offset(page.offset);

      if (productRows.length === 0) {
        return { items: [], nextOffset: null };
      }

      const variantRows = await db
        .select()
        .from(inventoryVariants)
        .where(eq(inventoryVariants.channelId, channelId));

      const variantsByProduct = new Map<
        string,
        (typeof variantRows)[number][]
      >();
      for (const variant of variantRows) {
        const list = variantsByProduct.get(variant.productId) ?? [];
        list.push(variant);
        variantsByProduct.set(variant.productId, list);
      }

      return {
        items: productRows.map((row) =>
          toProductRecord(row, variantsByProduct.get(row.id) ?? []),
        ),
        nextOffset:
          productRows.length === page.limit
            ? page.offset + productRows.length
            : null,
      };
    },

    async listLocations(scope: ChannelScope): Promise<readonly LocationRecord[]> {
      const channelId = await channelIdFor(scope);
      const rows = await db
        .select()
        .from(inventoryLocations)
        .where(eq(inventoryLocations.channelId, channelId))
        .orderBy(asc(inventoryLocations.name));
      return rows.map(toLocationRecord);
    },

    async listLevels(
      scope: ChannelScope,
      page: PageInput & { readonly locationExternalId?: string },
    ): Promise<Page<InventoryLevelRecord>> {
      const channelId = await channelIdFor(scope);
      const conditions = [eq(inventoryLevels.channelId, channelId)];
      if (page.locationExternalId) {
        conditions.push(
          eq(inventoryLocations.externalId, page.locationExternalId),
        );
      }
      const rows = await db
        .select({
          level: inventoryLevels,
          locationExternalId: inventoryLocations.externalId,
          variantExternalId: inventoryVariants.externalId,
        })
        .from(inventoryLevels)
        .innerJoin(
          inventoryLocations,
          eq(inventoryLocations.id, inventoryLevels.locationId),
        )
        .leftJoin(
          inventoryVariants,
          eq(inventoryVariants.id, inventoryLevels.variantId),
        )
        .where(and(...conditions))
        .orderBy(
          asc(inventoryLocations.name),
          asc(inventoryLevels.inventoryItemExternalId),
        )
        .limit(page.limit)
        .offset(page.offset);

      return {
        items: rows.map((row) =>
          toLevelRecord(
            row.level,
            row.variantExternalId,
            row.locationExternalId,
          ),
        ),
        nextOffset:
          rows.length === page.limit ? page.offset + rows.length : null,
      };
    },

    async findLevel(
      scope: ChannelScope,
      levelId: string,
    ): Promise<InventoryLevelRecord | null> {
      const channelId = await channelIdFor(scope);
      const row = await findLevelRow(channelId, levelId);
      if (!row) return null;
      return toLevelRecord(
        row.level,
        row.variantExternalId,
        row.locationExternalId,
      );
    },

    async updateLevel(
      input: UpdateLevelInput,
    ): Promise<UpdateLevelResult | null> {
      const channelId = await channelIdFor(input.scope);
      const existing = await findLevelRow(channelId, input.levelId);
      if (!existing) return null;

      const now = new Date();
      const [updated] = await db
        .update(inventoryLevels)
        .set({
          available: input.available,
          syncedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventoryLevels.id, input.levelId),
            eq(inventoryLevels.channelId, channelId),
          ),
        )
        .returning();
      if (!updated) return null;

      await db.insert(inventoryAdjustments).values({
        channelId,
        levelId: updated.id,
        inventoryItemExternalId: updated.inventoryItemExternalId,
        locationExternalId: existing.locationExternalId,
        reason: input.reason,
        source: input.source,
        delta: input.available - existing.level.available,
        previousAvailable: existing.level.available,
        newAvailable: input.available,
        actor: input.actor,
        note: input.note,
      });

      return {
        previous: toLevelRecord(
          existing.level,
          existing.variantExternalId,
          existing.locationExternalId,
        ),
        level: toLevelRecord(
          updated,
          existing.variantExternalId,
          existing.locationExternalId,
        ),
      };
    },

    async applyLevel(input: ApplyLevelInput): Promise<InventoryLevelRecord> {
      const channelId = await channelIdFor(input.scope);

      const [location] = await db
        .select({ id: inventoryLocations.id })
        .from(inventoryLocations)
        .where(
          and(
            eq(inventoryLocations.channelId, channelId),
            eq(inventoryLocations.externalId, input.locationExternalId),
          ),
        )
        .limit(1);
      if (!location) {
        throw new AppError("validation_failed", {
          context: {
            reason: "unknown_location",
            locationExternalId: input.locationExternalId,
          },
        });
      }

      const [variant] = await db
        .select({
          id: inventoryVariants.id,
          externalId: inventoryVariants.externalId,
        })
        .from(inventoryVariants)
        .where(
          and(
            eq(inventoryVariants.channelId, channelId),
            eq(
              inventoryVariants.inventoryItemExternalId,
              input.inventoryItemExternalId,
            ),
          ),
        )
        .limit(1);

      const [existing] = await db
        .select()
        .from(inventoryLevels)
        .where(
          and(
            eq(inventoryLevels.channelId, channelId),
            eq(
              inventoryLevels.inventoryItemExternalId,
              input.inventoryItemExternalId,
            ),
            eq(inventoryLevels.locationId, location.id),
          ),
        )
        .limit(1);

      const now = new Date();
      const [row] = await db
        .insert(inventoryLevels)
        .values({
          channelId,
          variantId: variant?.id ?? null,
          inventoryItemExternalId: input.inventoryItemExternalId,
          locationId: location.id,
          available: input.available,
          providerUpdatedAt: parseDate(input.providerUpdatedAt),
          syncedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            inventoryLevels.channelId,
            inventoryLevels.inventoryItemExternalId,
            inventoryLevels.locationId,
          ],
          set: {
            variantId: variant?.id ?? null,
            available: input.available,
            providerUpdatedAt: parseDate(input.providerUpdatedAt),
            syncedAt: now,
            updatedAt: now,
          },
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "inventory.level.apply" },
        });
      }

      const previousAvailable = existing?.available ?? 0;
      if (!existing || previousAvailable !== input.available) {
        await db.insert(inventoryAdjustments).values({
          channelId,
          levelId: row.id,
          inventoryItemExternalId: input.inventoryItemExternalId,
          locationExternalId: input.locationExternalId,
          reason: input.reason,
          source: input.source,
          delta: input.available - previousAvailable,
          previousAvailable,
          newAvailable: input.available,
          actor: input.actor,
        });
      }

      return toLevelRecord(
        row,
        variant?.externalId ?? null,
        input.locationExternalId,
      );
    },

    async deleteLevel(
      scope: ChannelScope,
      inventoryItemExternalId: string,
      locationExternalId: string,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      const [location] = await db
        .select({ id: inventoryLocations.id })
        .from(inventoryLocations)
        .where(
          and(
            eq(inventoryLocations.channelId, channelId),
            eq(inventoryLocations.externalId, locationExternalId),
          ),
        )
        .limit(1);
      if (!location) return;
      await db
        .delete(inventoryLevels)
        .where(
          and(
            eq(inventoryLevels.channelId, channelId),
            eq(
              inventoryLevels.inventoryItemExternalId,
              inventoryItemExternalId,
            ),
            eq(inventoryLevels.locationId, location.id),
          ),
        );
    },

    async upsertProduct(
      scope: ChannelScope,
      product: ProviderProduct,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      await upsertProductForChannel(channelId, product, null, new Map());
    },

    async deleteProduct(
      scope: ChannelScope,
      productExternalId: string,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      await db
        .delete(inventoryProducts)
        .where(
          and(
            eq(inventoryProducts.channelId, channelId),
            eq(inventoryProducts.externalId, productExternalId),
          ),
        );
    },

    async updateVariantByInventoryItem(
      scope: ChannelScope,
      inventoryItemExternalId: string,
      patch: VariantPatch,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      const set: {
        updatedAt: Date;
        sku?: string | null;
        tracked?: boolean;
      } = { updatedAt: new Date() };
      if (patch.sku !== undefined) set.sku = patch.sku;
      if (patch.tracked !== undefined) set.tracked = patch.tracked;

      await db
        .update(inventoryVariants)
        .set(set)
        .where(
          and(
            eq(inventoryVariants.channelId, channelId),
            eq(
              inventoryVariants.inventoryItemExternalId,
              inventoryItemExternalId,
            ),
          ),
        );
    },

    async upsertLocation(
      scope: ChannelScope,
      location: ProviderLocation,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      await upsertLocationForChannel(channelId, location, null);
    },

    async deleteLocation(
      scope: ChannelScope,
      locationExternalId: string,
    ): Promise<void> {
      const channelId = await channelIdFor(scope);
      await db
        .delete(inventoryLocations)
        .where(
          and(
            eq(inventoryLocations.channelId, channelId),
            eq(inventoryLocations.externalId, locationExternalId),
          ),
        );
    },

    async summarize(
      scope: ChannelScope,
      lowStockThreshold: number,
    ): Promise<InventorySummary> {
      const channelId = await channelIdFor(scope);

      const productRows = await db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventoryProducts)
        .where(eq(inventoryProducts.channelId, channelId));
      const variantRows = await db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventoryVariants)
        .where(eq(inventoryVariants.channelId, channelId));
      const locationRows = await db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventoryLocations)
        .where(eq(inventoryLocations.channelId, channelId));
      const levelRows = await db
        .select({ available: inventoryLevels.available })
        .from(inventoryLevels)
        .where(eq(inventoryLevels.channelId, channelId));

      return summarizeInventory(
        {
          products: productRows[0]?.value ?? 0,
          variants: variantRows[0]?.value ?? 0,
          locations: locationRows[0]?.value ?? 0,
          levels: levelRows,
        },
        lowStockThreshold,
      );
    },
  };
}
