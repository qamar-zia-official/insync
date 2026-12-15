import { describe, expect, test } from "bun:test";
import {
  canTransitionOrder,
  orderStatusForCancellation,
  orderStatusForWmsEvent,
} from "./order";

describe("order lifecycle", () => {
  test("allows the forward fulfilment path", () => {
    expect(canTransitionOrder("received", "submitted")).toBe(true);
    expect(canTransitionOrder("submitted", "accepted")).toBe(true);
    expect(canTransitionOrder("accepted", "picking")).toBe(true);
    expect(canTransitionOrder("picking", "packed")).toBe(true);
    expect(canTransitionOrder("packed", "shipped")).toBe(true);
    expect(canTransitionOrder("shipped", "delivered")).toBe(true);
  });

  test("rejects skipping or moving backwards", () => {
    expect(canTransitionOrder("received", "shipped")).toBe(false);
    expect(canTransitionOrder("delivered", "cancelled")).toBe(false);
    expect(canTransitionOrder("cancelled", "submitted")).toBe(false);
  });

  test("maps WMS events to lifecycle statuses", () => {
    expect(orderStatusForWmsEvent("accepted")).toBe("accepted");
    expect(orderStatusForWmsEvent("shipped")).toBe("shipped");
    expect(orderStatusForWmsEvent("cancelled")).toBe("cancelled");
  });

  test("does not cancel terminal orders", () => {
    expect(orderStatusForCancellation("received")).toBe("cancelled");
    expect(orderStatusForCancellation("packed")).toBe("cancelled");
    expect(orderStatusForCancellation("delivered")).toBeNull();
    expect(orderStatusForCancellation("cancelled")).toBeNull();
    expect(orderStatusForCancellation("failed")).toBeNull();
  });
});
