import { AppError } from "@repo/domain";
import type {
  CreatePendingInstallRecordInput,
  PendingInstallRepository,
} from "@repo/application/v1";
import { and, eq, gt, inArray } from "drizzle-orm";
import type { Database } from "../../client";
import { pendingInstalls } from "../../schema/schema";
import { toPendingInstallRecord } from "./mappers";

export function createPendingInstallRepository(
  db: Database,
): PendingInstallRepository {
  return {
    async create(input: CreatePendingInstallRecordInput) {
      const [row] = await db
        .insert(pendingInstalls)
        .values({
          organizationId: input.organizationId,
          provider: input.provider,
          externalId: input.externalId,
          state: input.state,
          scopes: [...input.scopes],
          redirectUri: input.redirectUri,
          requestId: input.requestId,
          userAgent: input.userAgent,
          status: "pending",
          expiresAt: new Date(input.expiresAt),
          createdAt: new Date(input.createdAt),
          updatedAt: new Date(input.createdAt),
        })
        .returning();

      if (!row) {
        throw new AppError("internal", {
          context: { operation: "pending_install.create" },
        });
      }
      return toPendingInstallRecord(row);
    },

    async revokePending(input) {
      const rows = await db
        .update(pendingInstalls)
        .set({
          status: "revoked",
          revokedAt: new Date(input.at),
          updatedAt: new Date(input.at),
        })
        .where(
          and(
            eq(pendingInstalls.organizationId, input.organizationId),
            eq(pendingInstalls.provider, input.provider),
            eq(pendingInstalls.externalId, input.externalId),
            eq(pendingInstalls.status, "pending"),
          ),
        )
        .returning({ id: pendingInstalls.id });
      return rows.length;
    },

    async claim(input) {
      const now = new Date(input.at);
      const [row] = await db
        .update(pendingInstalls)
        .set({
          status: "processing",
          claimedAt: now,
          callbackHost: input.callbackHost,
          providerTimestamp: input.providerTimestamp,
          updatedAt: now,
        })
        .where(
          and(
            eq(pendingInstalls.state, input.state),
            eq(pendingInstalls.provider, input.provider),
            input.externalId
              ? eq(pendingInstalls.externalId, input.externalId)
              : undefined,
            eq(pendingInstalls.status, "pending"),
            gt(pendingInstalls.expiresAt, now),
          ),
        )
        .returning();
      return row ? toPendingInstallRecord(row) : null;
    },

    async complete(input) {
      const now = new Date(input.at);
      const [row] = await db
        .update(pendingInstalls)
        .set({
          status: "consumed",
          channelId: input.channelId,
          consumedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(pendingInstalls.id, input.pendingInstallId),
            eq(pendingInstalls.status, "processing"),
          ),
        )
        .returning();
      return row ? toPendingInstallRecord(row) : null;
    },

    async fail(input) {
      const now = new Date(input.at);
      const [row] = await db
        .update(pendingInstalls)
        .set({
          status: "failed",
          failureReason: input.reason,
          failedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(pendingInstalls.id, input.pendingInstallId),
            inArray(pendingInstalls.status, ["pending", "processing"]),
          ),
        )
        .returning();
      return row ? toPendingInstallRecord(row) : null;
    },
  };
}
