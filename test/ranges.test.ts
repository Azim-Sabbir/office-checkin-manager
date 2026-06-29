import { describe, it, expect } from "vitest";
import { presetRange } from "../public/lib/ranges.js";

const now = new Date("2026-06-29T03:00:00Z"); // Dhaka 2026-06-29 09:00

describe("presetRange (Dhaka)", () => {
  it("today", () => expect(presetRange("today", now)).toEqual({ from: "2026-06-29", to: "2026-06-29" }));
  it("yesterday", () => expect(presetRange("yesterday", now)).toEqual({ from: "2026-06-28", to: "2026-06-28" }));
  it("this month", () => expect(presetRange("month", now)).toEqual({ from: "2026-06-01", to: "2026-06-29" }));
  it("last 30 days", () => expect(presetRange("last30", now)).toEqual({ from: "2026-05-31", to: "2026-06-29" }));
});
