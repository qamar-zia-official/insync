import { z } from "zod";
import { CHANNEL_STATUSES, PROVIDERS } from "@repo/domain";

export const ProviderSchema = z.enum(PROVIDERS);

export const ChannelStatusSchema = z.enum(CHANNEL_STATUSES);

export const OrganizationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const CreateOrganizationRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, digits and hyphens."),
});
export type CreateOrganizationRequest = z.infer<
  typeof CreateOrganizationRequestSchema
>;

export const OrganizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});
export type OrganizationParams = z.infer<typeof OrganizationParamsSchema>;

export const ChannelSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  provider: ProviderSchema,
  externalId: z.string(),
  name: z.string().nullable(),
  status: ChannelStatusSchema,
  installedAt: z.string(),
  uninstalledAt: z.string().nullable(),
});
export type Channel = z.infer<typeof ChannelSchema>;

export const ChannelParamsSchema = z.object({
  organizationId: z.string().uuid(),
  channelId: z.string().uuid(),
});
export type ChannelParams = z.infer<typeof ChannelParamsSchema>;

export const ChannelLevelParamsSchema = ChannelParamsSchema.extend({
  levelId: z.string().uuid(),
});
export type ChannelLevelParams = z.infer<typeof ChannelLevelParamsSchema>;

export const ListOrganizationsResponseSchema = z.object({
  data: z.array(OrganizationSchema),
});
export type ListOrganizationsResponse = z.infer<
  typeof ListOrganizationsResponseSchema
>;

export const CreateOrganizationResponseSchema = z.object({
  data: OrganizationSchema,
});
export type CreateOrganizationResponse = z.infer<
  typeof CreateOrganizationResponseSchema
>;

export const GetOrganizationResponseSchema = z.object({
  data: OrganizationSchema,
});
export type GetOrganizationResponse = z.infer<
  typeof GetOrganizationResponseSchema
>;

export const ListChannelsResponseSchema = z.object({
  data: z.array(ChannelSchema),
});
export type ListChannelsResponse = z.infer<
  typeof ListChannelsResponseSchema
>;

export const GetChannelResponseSchema = z.object({
  data: ChannelSchema,
});
export type GetChannelResponse = z.infer<typeof GetChannelResponseSchema>;
