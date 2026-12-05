import type {
  ChannelCredentials,
  ChannelRecord,
  ChannelScope,
  ProviderKey,
} from "@repo/domain";
import { AppError } from "@repo/domain";
import type {
  ChannelRepository,
  UpsertChannelInput,
} from "@repo/application/v1";
import { and, asc, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { channelCredentials, channels } from "../../schema/schema";
import { toChannelRecord } from "./mappers";

export function createChannelRepository(db: Database): ChannelRepository {
  async function findRow(scope: ChannelScope) {
    const [row] = await db
      .select()
      .from(channels)
      .where(
        and(
          eq(channels.organizationId, scope.organizationId),
          eq(channels.provider, scope.provider),
          eq(channels.externalId, scope.externalId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function requireChannelId(scope: ChannelScope): Promise<string> {
    const row = await findRow(scope);
    if (!row) {
      throw new AppError("not_found", {
        context: {
          organizationId: scope.organizationId,
          provider: scope.provider,
          externalId: scope.externalId,
        },
      });
    }
    return row.id;
  }

  return {
    async upsert(input: UpsertChannelInput): Promise<ChannelRecord> {
      const [existing] = await db
        .select({
          id: channels.id,
          organizationId: channels.organizationId,
        })
        .from(channels)
        .where(
          and(
            eq(channels.provider, input.provider),
            eq(channels.externalId, input.externalId),
          ),
        )
        .limit(1);

      if (existing && existing.organizationId !== input.organizationId) {
        throw new AppError("conflict", {
          context: {
            reason: "channel_owned_by_another_organization",
            provider: input.provider,
            externalId: input.externalId,
          },
        });
      }

      const now = new Date();
      const [row] = await db
        .insert(channels)
        .values({
          organizationId: input.organizationId,
          provider: input.provider,
          externalId: input.externalId,
          name: input.name,
          status: input.status,
          installedAt: new Date(input.installedAt),
          uninstalledAt: input.uninstalledAt
            ? new Date(input.uninstalledAt)
            : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [channels.provider, channels.externalId],
          set: {
            name: input.name,
            status: input.status,
            uninstalledAt: input.uninstalledAt
              ? new Date(input.uninstalledAt)
              : null,
            updatedAt: now,
          },
        })
        .returning();

      if (!row) {
        throw new AppError("internal", {
          context: { operation: "channel.upsert" },
        });
      }
      return toChannelRecord(row);
    },

    async find(scope: ChannelScope): Promise<ChannelRecord | null> {
      const row = await findRow(scope);
      return row ? toChannelRecord(row) : null;
    },

    async findById(
      organizationId: string,
      channelId: string,
    ): Promise<ChannelRecord | null> {
      const [row] = await db
        .select()
        .from(channels)
        .where(
          and(
            eq(channels.organizationId, organizationId),
            eq(channels.id, channelId),
          ),
        )
        .limit(1);
      return row ? toChannelRecord(row) : null;
    },

    async findByProviderExternalId(
      provider: ProviderKey,
      externalId: string,
    ): Promise<ChannelRecord | null> {
      const [row] = await db
        .select()
        .from(channels)
        .where(
          and(
            eq(channels.provider, provider),
            eq(channels.externalId, externalId),
          ),
        )
        .limit(1);
      return row ? toChannelRecord(row) : null;
    },

    async listByOrganization(
      organizationId: string,
    ): Promise<readonly ChannelRecord[]> {
      const rows = await db
        .select()
        .from(channels)
        .where(eq(channels.organizationId, organizationId))
        .orderBy(asc(channels.provider), asc(channels.externalId));
      return rows.map(toChannelRecord);
    },

    async markUninstalled(
      scope: ChannelScope,
      at: string,
    ): Promise<ChannelRecord | null> {
      const [row] = await db
        .update(channels)
        .set({
          status: "uninstalled",
          uninstalledAt: new Date(at),
          updatedAt: new Date(at),
        })
        .where(
          and(
            eq(channels.organizationId, scope.organizationId),
            eq(channels.provider, scope.provider),
            eq(channels.externalId, scope.externalId),
          ),
        )
        .returning();
      return row ? toChannelRecord(row) : null;
    },

    async saveCredentials(
      scope: ChannelScope,
      credentials: ChannelCredentials,
    ): Promise<void> {
      const channelId = await requireChannelId(scope);
      const now = new Date();
      await db
        .insert(channelCredentials)
        .values({
          channelId,
          provider: scope.provider,
          accessToken: credentials.accessToken,
          scope: credentials.scope,
          refreshToken: credentials.refreshToken,
          expiresAt: credentials.expiresAt
            ? new Date(credentials.expiresAt)
            : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [channelCredentials.channelId],
          set: {
            accessToken: credentials.accessToken,
            scope: credentials.scope,
            refreshToken: credentials.refreshToken,
            expiresAt: credentials.expiresAt
              ? new Date(credentials.expiresAt)
              : null,
            updatedAt: now,
          },
        });
    },

    async getCredentials(
      scope: ChannelScope,
    ): Promise<ChannelCredentials | null> {
      const channelId = await requireChannelId(scope);
      const [row] = await db
        .select()
        .from(channelCredentials)
        .where(eq(channelCredentials.channelId, channelId))
        .limit(1);
      if (!row) return null;
      return {
        accessToken: row.accessToken,
        scope: row.scope,
        refreshToken: row.refreshToken,
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      };
    },
  };
}
