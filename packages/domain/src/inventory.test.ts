import { describe, expect, test } from "bun:test";
import {
  computeAvailable,
  summarizeInventory,
} from "./inventory";
import {
  canTransitionSync,
  EMPTY_SYNC_COUNTS,
} from "./sync";
import { canTransitionWebhook } from "./webhook";

describe("inventory domain", () => {
  test("computeAvailable only sums available quantities", () => {
    expect(
      computeAvailable([
        { name: "available", quantity: 7 },
        { name: "committed", quantity: 3 },
        { name: "available", quantity: 2 },
      ]),
    ).toBe(9);
    expect(computeAvailable([])).toBe(0);
  });

  test("summarizeInventory derives totals from levels", () => {
    const summary = summarizeInventory(
      {
        products: 2,
        variants: 3,
        locations: 1,
        levels: [
          { available: 0 },
          { available: 4 },
          { available: 10 },
        ],
      },
      5,
    );

    expect(summary).toEqual({
      totalProducts: 2,
      totalVariants: 3,
      totalLocations: 1,
      totalLevels: 3,
      totalAvailable: 14,
      outOfStock: 1,
      lowStock: 2,
    });
  });

  test("sync runs only leave running once", () => {
    expect(canTransitionSync("running", "succeeded")).toBe(true);
    expect(canTransitionSync("running", "failed")).toBe(true);
    expect(canTransitionSync("succeeded", "failed")).toBe(false);
    expect(canTransitionSync("failed", "running")).toBe(false);
    expect(EMPTY_SYNC_COUNTS).toEqual({
      products: 0,
      variants: 0,
      locations: 0,
      levels: 0,
    });
  });

  test("webhook claims move to a terminal state", () => {
    expect(canTransitionWebhook("processing", "processed")).toBe(true);
    expect(canTransitionWebhook("processing", "failed")).toBe(true);
    expect(canTransitionWebhook("processed", "failed")).toBe(false);
  });
});
