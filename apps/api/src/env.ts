import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: z.coerce.number().int().positive().max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  OPERATOR_API_TOKEN: z.string().min(16).optional(),
  WEB_APP_URL: z.string().url().optional(),
  SHOPIFY_CLIENT_ID: z.string().min(1),
  SHOPIFY_CLIENT_SECRET: z.string().min(1),
  SHOPIFY_WEBHOOK_SECRET: z.string().min(1),
  SHOPIFY_APP_HOST: z.string().min(1).optional(),
  SHOPIFY_WEBHOOK_BASE_URL: z.string().url().optional(),
  WMS_WEBHOOK_SECRET: z.string().min(1),
  WMS_WAREHOUSE_ID: z.string().min(1).default("mock-warehouse"),
  SHIPPO_API_TOKEN: z.string().min(1).optional(),
  MAPBOX_ACCESS_TOKEN: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  NOTIFY_EMAIL: z.string().email().optional(),
  NOTIFY_FROM_EMAIL: z.string().email().optional(),
  TIKTOK_APP_KEY: z.string().min(1).optional(),
  TIKTOK_APP_SECRET: z.string().min(1).optional(),
  TIKTOK_SERVICE_ID: z.string().min(1).optional(),
});

export type Env = z.infer<typeof EnvSchema> & {
  readonly SHOPIFY_APP_HOST: string;
};

export interface EnvLoadError {
  readonly missing: readonly string[];
}

/**
 * Validate the process environment once, at the composition root. Production
 * fails closed when the operator token is absent.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .filter((issue) => issue.code === "invalid_type")
      .map((issue) => issue.path.join("."));
    throw new Error(
      `Invalid environment: ${
        missing.length > 0 ? missing.join(", ") : "See validation errors"
      }`,
    );
  }

  const env = parsed.data;
  if (env.NODE_ENV === "production" && !env.OPERATOR_API_TOKEN) {
    throw new Error(
      "OPERATOR_API_TOKEN is required in production; refusing to start.",
    );
  }

  return {
    ...env,
    SHOPIFY_APP_HOST: env.SHOPIFY_APP_HOST ?? `localhost:${env.API_PORT}`,
  };
}
