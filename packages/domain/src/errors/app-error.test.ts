import { describe, expect, test } from "bun:test";
import { AppError, isAppError } from "./app-error";

describe("AppError", () => {
  test("message includes code, retryability and context", () => {
    const error = new AppError("dependency_failed", {
      context: {
        operation: "order.submit",
        provider: "shippo",
        status: 502,
        retryableField: true,
        nullField: null,
      },
    });

    expect(error.message).toBe(
      'An upstream dependency failed. [code=dependency_failed retryable=true nullField=null operation="order.submit" provider="shippo" retryableField=true status=502]',
    );
    expect(error.toString()).toBe(`AppError: ${error.message}`);
  });

  test("publicMessage stays generic while the message carries detail", () => {
    const error = new AppError("validation_failed", {
      context: { reason: "invalid_page" },
    });

    expect(error.publicMessage).toBe("The request is invalid.");
    expect(error.message).toContain("reason=\"invalid_page\"");
    expect(error.message.startsWith(error.publicMessage)).toBe(true);
  });

  test("nested AppError causes appear in the printed detail", () => {
    const root = new AppError("unauthenticated", {
      context: { provider: "tiktok", status: 401 },
    });
    const wrapper = new AppError("dependency_failed", {
      cause: root,
      context: { operation: "oauth.token" },
    });

    expect(wrapper.message).toContain("operation=\"oauth.token\"");
    expect(wrapper.message).toContain(
      'causedBy unauthenticated: Authentication is required. [code=unauthenticated retryable=false provider="tiktok" status=401]',
    );
  });

  test("foreign Error causes are summarised", () => {
    const cause = new TypeError("Cannot read properties of undefined");
    const error = new AppError("internal", { cause });

    expect(error.message).toBe(
      "An unexpected error occurred. [code=internal retryable=true] <- causedBy TypeError: Cannot read properties of undefined",
    );
  });

  test("non-Error causes are stringified", () => {
    const error = new AppError("dependency_failed", { cause: "boom" });

    expect(error.message).toBe(
      'An upstream dependency failed. [code=dependency_failed retryable=true] <- causedBy boom',
    );
  });

  test("long context values are truncated", () => {
    const error = new AppError("validation_failed", {
      context: { blob: "x".repeat(1_000) },
    });

    expect(error.message).toContain(`"x`);
    expect(error.message.length).toBeLessThan(500);
    expect(error.message).toContain("…");
  });

  test("toJSON exposes both the detailed and client-safe message", () => {
    const error = new AppError("not_found", {
      context: { orderId: "order_1" },
    });

    expect(error.toJSON()).toEqual({
      name: "AppError",
      code: "not_found",
      message: error.message,
      publicMessage: "The requested resource was not found.",
      retryable: false,
      context: { orderId: "order_1" },
    });
  });

  test("errors without context or cause stay compact", () => {
    const error = new AppError("conflict");

    expect(error.message).toBe(
      "The resource is in a conflicting state. [code=conflict retryable=false]",
    );
    expect(error.retryable).toBe(false);
    expect(isAppError(error)).toBe(true);
  });
});
