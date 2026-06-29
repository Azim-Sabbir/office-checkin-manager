import { describe, it, expect } from "vitest";
import { summarize, formatDuration } from "../lib/stats";

describe("summarize (avg over worked days)", () => {
  it("counts distinct worked days, sums minutes, averages over days", () => {
    const rows = [
      { work_date: "2026-06-29", duration_minutes: 480 },
      { work_date: "2026-06-29", duration_minutes: 60 }, // 2 sessions same day => 1 day, 540 min
      { work_date: "2026-06-28", duration_minutes: 420 },
    ];
    expect(summarize(rows)).toEqual({ days: 2, totalMinutes: 960, avgMinutes: 480 });
  });
  it("ignores open (null-duration) sessions", () => {
    const rows = [
      { work_date: "2026-06-29", duration_minutes: null },
      { work_date: "2026-06-28", duration_minutes: 300 },
    ];
    expect(summarize(rows)).toEqual({ days: 1, totalMinutes: 300, avgMinutes: 300 });
  });
  it("handles empty", () => {
    expect(summarize([])).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 });
  });
});

describe("formatDuration", () => {
  it("formats hours and zero-padded minutes", () => {
    expect(formatDuration(492)).toBe("8h 12m");
    expect(formatDuration(60)).toBe("1h 00m");
    expect(formatDuration(5)).toBe("0h 05m");
  });
});
