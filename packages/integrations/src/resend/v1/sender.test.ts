import { describe, expect, test } from "bun:test";
import {
  createResendNotificationSender,
  createResendRuntime,
} from "./sender";
import { createNoopNotificationSender } from "./noop";
import { createCapturingLogger } from "@repo/application/testing";

function runtimeWith(
  fetchImpl: (
    input: URL | RequestInfo,
    init?: RequestInit,
  ) => Promise<Response>,
) {
  return createResendRuntime("re-key", "from@example.com", "to@example.com", {
    fetch: fetchImpl as unknown as typeof fetch,
    timeoutMs: 1000,
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Resend notification sender", () => {
  test("sends an email with the configured from/to", async () => {
    const requests: { url: URL; init: RequestInit }[] = [];
    const sender = createResendNotificationSender(
      runtimeWith(async (input, init) => {
        requests.push({ url: new URL(input.toString()), init: init! });
        return jsonResponse({ id: "email-1" });
      }),
    );

    await sender.send({ subject: "Order shipped", body: "Tracking 1." });

    expect(requests[0]?.url.host).toBe("api.resend.com");
    expect(requests[0]?.url.pathname).toBe("/emails");
    const body = JSON.parse(String(requests[0]?.init.body)) as Record<
      string,
      string
    >;
    expect(body.from).toBe("from@example.com");
    expect(body.to).toBe("to@example.com");
    expect(body.subject).toBe("Order shipped");
    expect(body.text).toBe("Tracking 1.");
  });

  test("maps provider failures to stable error codes", async () => {
    const sender = createResendNotificationSender(
      runtimeWith(async () => jsonResponse({}, 429)),
    );
    expect(sender.send({ subject: "x", body: "y" })).rejects.toMatchObject({
      code: "rate_limited",
    });

    const unauthorized = createResendNotificationSender(
      runtimeWith(async () => jsonResponse({}, 401)),
    );
    expect(
      unauthorized.send({ subject: "x", body: "y" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  test("noop sender logs without sending", async () => {
    const logger = createCapturingLogger();
    const sender = createNoopNotificationSender(logger);

    await sender.send({ subject: "Order shipped", body: "Tracking 1." });

    expect(
      logger.entries.some((entry) => entry.event === "notification.noop"),
    ).toBe(true);
  });
});
