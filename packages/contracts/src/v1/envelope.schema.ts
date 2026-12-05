import { z } from "zod";
import { APP_ERROR_CODES } from "@repo/domain";

export const ErrorCodeSchema = z.enum(APP_ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorBodySchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  requestId: z.string(),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

export const ErrorResponseSchema = z.object({ error: ErrorBodySchema });
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const PageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export const PageSchema = z.object({
  limit: z.number().int(),
  offset: z.number().int(),
  nextOffset: z.number().int().nullable(),
});
export type Page = z.infer<typeof PageSchema>;

export const CursorPageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(25),
  cursor: z.string().trim().min(1).max(2_048).optional(),
});
export type CursorPageQuery = z.infer<typeof CursorPageQuerySchema>;

export const CursorPageSchema = z.object({
  limit: z.number().int(),
  nextCursor: z.string().nullable(),
});
export type CursorPage = z.infer<typeof CursorPageSchema>;
