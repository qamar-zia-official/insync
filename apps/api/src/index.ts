import { createApp } from "./app";
import { loadEnv } from "./env";
import { createJsonLogger } from "./lib/adapters";

const env = loadEnv();
const logger = createJsonLogger();
const app = createApp(env, logger);

logger.info("api.started", { port: env.API_PORT, env: env.NODE_ENV });

export default {
  port: env.API_PORT,
  fetch: app.fetch,
};
