import { describe, expect, test } from "bun:test";
import { createTikTokShopOAuthConnector } from "./oauth.connector";
import { createTikTokShopRuntime } from "./config";

const APP_KEY = "app-key";
const APP_SECRET = "app-secret";
const SERVICE_ID = "service-id";
const AUTH_CODE = "auth-code";
const SHOP_ID = "7494049642642441621";
const SHOP_CIPHER = "cipher";

function runtimeWith(
  fetchImpl: (input: URL | RequestInfo) => Promise<Response>,
  now = new Date(0),
) {
  return createTikTokShopRuntime(APP_KEY, APP_SECRET, {
    fetch: fetchImpl as unknown as typeof fetch,
    now: () => now,
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tokenFetch(): (input: URL | RequestInfo) => Promise<Response> {
  return async (input) => {
    const url = new URL(input.toString());
    expect(url.pathname).toBe("/api/v2/token/get");
    return jsonResponse({
      code: 0,
      data: {
        access_token: "access-token",
        refresh_token: "refresh-token",
        access_token_expire_in: 7_776_000,
        granted_scopes: ["order.read"],
      },
    });
  };
}

describe("TikTok Shop OAuth connector", () => {
  test("builds the seller authorization URL", () => {
    const connector = createTikTokShopOAuthConnector({
      runtime: runtimeWith(tokenFetch()),
      serviceId: SERVICE_ID,
    });

    expect(
      connector.begin({ state: "state-1" }),
    ).toBe("https://services.tiktokshop.com/open/authorize?service_id=service-id&state=state-1");
    expect(
      connector.begin({ state: "state-2", useUsDomain: true }),
    ).toBe("https://services.us.tiktokshop.com/open/authorize?service_id=service-id&state=state-2");
  });

  test("exchanges the code and resolves the authorized shop cipher", async () => {
    const connector = createTikTokShopOAuthConnector({
      runtime: runtimeWith(async (input) => {
        const url = new URL(input.toString());
        if (url.host === "auth.tiktok-shops.com") return tokenFetch()(input);
        if (url.pathname === "/authorization/202309/shops") {
          return jsonResponse({
            code: 0,
            data: {
              shops: [
                { id: SHOP_ID, name: "Demo Shop", cipher: SHOP_CIPHER },
              ],
            },
          });
        }
        throw new Error(`unexpected url ${url.toString()}`);
      }),
      serviceId: SERVICE_ID,
    });

    const result = await connector.callback({ code: AUTH_CODE, shopId: SHOP_ID });
    expect(result.session.shopId).toBe(SHOP_ID);
    expect(result.session.shopCipher).toBe(SHOP_CIPHER);
    expect(result.session.accessToken).toBe("access-token");
    expect(result.session.scope).toBe("order.read");
  });
});
