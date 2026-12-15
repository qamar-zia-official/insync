import { z } from "zod";

export const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().nullish(),
  access_token_expire_in: z.number().int().positive(),
  granted_scopes: z.array(z.string()).default([]),
});

export const AuthorizedShopsSchema = z.object({
  shops: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().nullable().default(null),
      cipher: z.string().nullable().default(null),
    }),
  ),
});

export type TokenResponse = z.infer<typeof TokenResponseSchema>;
export type AuthorizedShop = z.infer<
  typeof AuthorizedShopsSchema
>["shops"][number];
