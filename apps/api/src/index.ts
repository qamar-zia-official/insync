import { Hono } from "hono";
import { createApp } from "./http-app";
import { loadEnv } from "./env";
import { createJsonLogger } from "./lib/adapters";
import type { AppEnv } from "./lib/types";

/**
 * Vercel's Hono preset detects the default-exported Hono app in this entry file.
 * Local development/start uses `src/serve.ts` (Bun.serve).
 */
const env = loadEnv();
const logger = createJsonLogger();
const app: Hono<AppEnv> = createApp(env, logger);

export default app;
