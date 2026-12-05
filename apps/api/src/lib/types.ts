
import type { Hono } from "hono";
import type { Env } from "../env";
import type { Container } from "../composition";

export interface AppVariables {
  requestId: string;
  env: Env;
  container: Container;
  operator: string;
}

export type AppEnv = { Variables: AppVariables };
export type App = Hono<AppEnv>;
