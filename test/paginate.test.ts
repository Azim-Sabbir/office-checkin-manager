import { describe, it, expect } from "vitest";
import { paginate } from "../public/lib/paginate.js";

const nums = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("paginate", () => {
  it("returns the first page slice and metadata for a full dataset", () => {
    const r = paginate(nums(25), 0, 10);
    expect(r.items).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.page).toBe(0);
    expect(r.pageCount).toBe(3);
    expect(r.total).toBe(25);
    expect(r.hasPrev).toBe(false);
    expect(r.hasNext).toBe(true);
  });

  it("returns a middle page slice", () => {
    const r = paginate(nums(25), 1, 10);
    expect(r.items).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(r.hasPrev).toBe(true);
    expect(r.hasNext).toBe(true);
  });

  it("returns a short final page and marks hasNext false", () => {
    const r = paginate(nums(25), 2, 10);
    expect(r.items).toEqual([20, 21, 22, 23, 24]);
    expect(r.page).toBe(2);
    expect(r.hasNext).toBe(false);
    expect(r.hasPrev).toBe(true);
  });

  it("clamps a too-high page to the last page", () => {
    const r = paginate(nums(25), 99, 10);
    expect(r.page).toBe(2);
    expect(r.items).toEqual([20, 21, 22, 23, 24]);
    expect(r.hasNext).toBe(false);
  });

  it("clamps a negative page to the first page", () => {
    const r = paginate(nums(25), -3, 10);
    expect(r.page).toBe(0);
    expect(r.hasPrev).toBe(false);
  });

  it("treats an exact multiple as a whole number of pages", () => {
    const r = paginate(nums(20), 1, 10);
    expect(r.items).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(r.pageCount).toBe(2);
    expect(r.hasNext).toBe(false);
  });

  it("handles an empty dataset as a single empty page", () => {
    const r = paginate([], 0, 10);
    expect(r.items).toEqual([]);
    expect(r.page).toBe(0);
    expect(r.pageCount).toBe(1);
    expect(r.total).toBe(0);
    expect(r.hasPrev).toBe(false);
    expect(r.hasNext).toBe(false);
  });

  it("keeps everything on one page when total does not exceed page size", () => {
    const r = paginate(nums(7), 0, 10);
    expect(r.items).toEqual(nums(7));
    expect(r.pageCount).toBe(1);
    expect(r.hasNext).toBe(false);
  });
});
