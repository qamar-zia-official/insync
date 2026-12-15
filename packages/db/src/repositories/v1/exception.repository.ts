import { AppError } from "@repo/domain";
import type {
  CreateExceptionInput,
  ExceptionRepository,
  ListExceptionsQuery,
  ResolveExceptionInput,
} from "@repo/application/v1";
import { and, desc, eq } from "drizzle-orm";
import type { Database } from "../../client";
import { orderExceptions } from "../../schema/schema";
import { toExceptionRecord } from "./mappers";

export function createExceptionRepository(
  db: Database,
): ExceptionRepository {
  return {
    async create(input: CreateExceptionInput) {
      const [row] = await db
        .insert(orderExceptions)
        .values({
          organizationId: input.organizationId,
          orderId: input.orderId,
          type: input.type,
          status: "open",
          message: input.message,
          details: input.details,
          createdAt: new Date(input.createdAt),
          updatedAt: new Date(input.createdAt),
        })
        .returning();
      if (!row) {
        throw new AppError("internal", {
          context: { operation: "exception.create" },
        });
      }
      return toExceptionRecord(row);
    },

    async list(organizationId: string, query: ListExceptionsQuery) {
      const conditions = [eq(orderExceptions.organizationId, organizationId)];
      if (query.status) {
        conditions.push(eq(orderExceptions.status, query.status));
      }
      const rows = await db
        .select()
        .from(orderExceptions)
        .where(and(...conditions))
        .orderBy(desc(orderExceptions.createdAt))
        .limit(query.limit)
        .offset(query.offset);
      return {
        items: rows.map(toExceptionRecord),
        nextOffset:
          rows.length === query.limit ? query.offset + rows.length : null,
      };
    },

    async resolve(input: ResolveExceptionInput) {
      const now = new Date(input.at);
      const [row] = await db
        .update(orderExceptions)
        .set({
          status: input.status,
          resolutionNote: input.note,
          resolvedBy: input.actor,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(orderExceptions.organizationId, input.organizationId),
            eq(orderExceptions.id, input.exceptionId),
            eq(orderExceptions.status, "open"),
          ),
        )
        .returning();
      return row ? toExceptionRecord(row) : null;
    },
  };
}
