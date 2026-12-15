import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Logger } from "@repo/application/v1";
import { createContainer } from "./composition";
import type { Env } from "./env";
import { onError, notFound } from "./lib/errors";
import type { App, AppEnv } from "./lib/types";
import { createShopifyRoutes } from "./routes/shopify";
import { createTikTokRoutes } from "./routes/tiktok";
import { createV1Router } from "./v1/router";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function createCors(env: Env) {
  const allowed = new Set<string>();
  if (env.WEB_APP_URL) {
    allowed.add(env.WEB_APP_URL.replace(/\/$/, ""));
  }

  return cors({
    origin: (origin) => {
      if (!origin) return "";
      if (allowed.has(origin)) return origin;
      if (
        env.NODE_ENV !== "production" &&
        /^https?:\/\/localhost(:\d+)?$/.test(origin)
      ) {
        return origin;
      }
      return "";
    },
    allowHeaders: ["authorization", "content-type", "x-request-id"],
    allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    exposeHeaders: ["x-request-id"],
    maxAge: 600,
  });
}

export function createApp(env: Env, logger: Logger): App {
  const container = createContainer(env, logger);
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("env", env);
    c.set("container", container);
    const candidate = c.req.header("x-request-id");
    const requestId =
      candidate && REQUEST_ID_PATTERN.test(candidate)
        ? candidate
        : crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("x-request-id", requestId);
    await next();
  });

  app.use("*", createCors(env));

  app.get("/health", (c) =>
    c.json({ data: { status: "ok", requestId: c.get("requestId") } }),
  );

  app.route("/", createShopifyRoutes());
  app.route("/", createTikTokRoutes());
  app.route("/v1", createV1Router());

  app.onError(onError);
  app.notFound(notFound);

  return app;
}
