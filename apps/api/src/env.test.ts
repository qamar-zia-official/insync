import { describe, expect, test } from "bun:test";
import { loadEnv } from "./env";

const base = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  SHOPIFY_CLIENT_ID: "client-id",
  SHOPIFY_CLIENT_SECRET: "client-secret",
  SHOPIFY_WEBHOOK_SECRET: "webhook-secret",
  WMS_WEBHOOK_SECRET: "wms-webhook-secret",
};

describe("loadEnv", () => {
  test("ignores unrelated process environment variables", () => {
    const env = loadEnv({ ...base, UNRELATED: "value" });
    expect(env.API_PORT).toBe(3000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.SHOPIFY_APP_HOST).toBe("localhost:3000");
    expect(env.WMS_WAREHOUSE_ID).toBe("mock-warehouse");
  });

  test("honours explicit host and port", () => {
    const env = loadEnv({
      ...base,
      API_PORT: "8080",
      SHOPIFY_APP_HOST: "api.example.com",
    });
    expect(env.SHOPIFY_APP_HOST).toBe("api.example.com");
  });

  test("fails closed in production without an operator token", () => {
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production" }),
    ).toThrow(/OPERATOR_API_TOKEN/);
  });

  test("accepts production with a token", () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: "production",
      OPERATOR_API_TOKEN: "0123456789abcdef",
    });
    expect(env.OPERATOR_API_TOKEN).toBe("0123456789abcdef");
  });

  test("rejects missing required configuration", () => {
    expect(() => loadEnv({})).toThrow(/Invalid environment/);
  });
});
