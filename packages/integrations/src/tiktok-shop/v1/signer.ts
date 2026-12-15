import type { TikTokShopQueryValue } from "./types";

export type { TikTokShopQueryValue } from "./types";

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return toHex(signature);
}

/**
 * TikTok Shop Open API request signing: HMAC-SHA256 hex over the request path
 * followed by every query parameter (except `sign` and `access_token`) sorted
 * by key and concatenated as `keyvalue`, then the exact request body bytes.
 */
export async function signTikTokShopRequest(input: {
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly body: string | null;
  readonly appSecret: string;
}): Promise<string> {
  const keys = Object.keys(input.query)
    .filter((key) => key !== "sign" && key !== "access_token")
    .sort();

  let toSign = input.path;
  for (const key of keys) {
    toSign += `${key}${input.query[key] ?? ""}`;
  }
  if (input.body !== null && input.body.length > 0) {
    toSign += input.body;
  }

  return hmacHex(input.appSecret, toSign);
}
