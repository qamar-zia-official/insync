import { describe, expect, test } from "bun:test";
import { signTikTokShopRequest } from "./signer";

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

describe("TikTok Shop request signing", () => {
  test("signs path, sorted query values and body without separators", async () => {
    const sign = await signTikTokShopRequest({
      path: "/authorization/202309/shops",
      query: {
        timestamp: "1700000000",
        app_key: "app-key",
        shop_id: "12345",
      },
      body: null,
      appSecret: "app-secret",
    });

    expect(sign).toBe(
      await hmacHex(
        "app-secret",
        "/authorization/202309/shopsapp_keyapp-keyshop_id12345timestamp1700000000",
      ),
    );
  });

  test("ignores sign and access_token parameters and signs the exact body", async () => {
    const body = JSON.stringify({ ids: ["1"] });
    const sign = await signTikTokShopRequest({
      path: "/order/202309/orders",
      query: {
        access_token: "token",
        sign: "should-be-ignored",
        timestamp: "1700000000",
        app_key: "app-key",
      },
      body,
      appSecret: "app-secret",
    });

    expect(sign).toBe(
      await hmacHex(
        "app-secret",
        `/order/202309/ordersapp_keyapp-keytimestamp1700000000${body}`,
      ),
    );
  });
});
