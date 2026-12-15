import { WmsEventPayloadSchema, type WmsEventPayload } from "@repo/contracts/v1";

export type WmsWebhookVerification =
  | { readonly ok: true; readonly value: WmsEventPayload }
  | { readonly ok: false; readonly reason: string };

export interface WmsWebhookVerifierConfig {
  readonly secret: string;
}

export interface WmsWebhookVerifier {
  verify(input: {
    readonly rawBody: string;
    readonly headers: Readonly<Record<string, string | undefined>>;
  }): Promise<WmsWebhookVerification>;
}

const SIGNATURE_HEADER = "x-wms-signature";

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacHex(secret: string, value: string): Promise<string> {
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
    encoder.encode(value),
  );
  return toHex(signature);
}

function timingSafeEqual(left: string, right: string): boolean {
  let mismatch = left.length === right.length ? 0 : 1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |=
      (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

export function createWmsWebhookVerifier(
  config: WmsWebhookVerifierConfig,
): WmsWebhookVerifier {
  return {
    async verify(input) {
      const signature = input.headers[SIGNATURE_HEADER];
      if (!signature) return { ok: false, reason: "missing_signature" };

      const expected = await hmacHex(config.secret, input.rawBody);
      if (!timingSafeEqual(expected, signature)) {
        return { ok: false, reason: "invalid_signature" };
      }

      let json: unknown;
      try {
        json = JSON.parse(input.rawBody);
      } catch {
        return { ok: false, reason: "invalid_json" };
      }

      const parsed = WmsEventPayloadSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, reason: "invalid_payload" };
      }
      return { ok: true, value: parsed.data };
    },
  };
}
