import { describe, it, expect } from "vitest";
import {
  weekday,
  weekStartDate,
  weekRange,
  monthRange,
  parseWeekend,
  isWeekend,
  totalMinutes,
  dailyAvg,
  weekBars,
} from "../public/lib/week.js";

describe("weekday", () => {
  it("2026-06-30 is Tuesday (2)", () => expect(weekday("2026-06-30")).toBe(2));
  it("2026-06-28 is Sunday (0)", () => expect(weekday("2026-06-28")).toBe(0));
  it("2026-06-26 is Friday (5)", () => expect(weekday("2026-06-26")).toBe(5));
});

describe("weekStartDate", () => {
  it("Sunday-start week of 2026-06-30 is 2026-06-28", () =>
    expect(weekStartDate("2026-06-30", 0)).toBe("2026-06-28"));
  it("Monday-start week of 2026-06-30 is 2026-06-29", () =>
    expect(weekStartDate("2026-06-30", 1)).toBe("2026-06-29"));
  it("a day that is the week start returns itself", () =>
    expect(weekStartDate("2026-06-28", 0)).toBe("2026-06-28"));
});

describe("weekRange", () => {
  it("Sunday-start week of 2026-06-30 spans 2026-06-28..2026-07-04", () =>
    expect(weekRange("2026-06-30", 0)).toEqual({ from: "2026-06-28", to: "2026-07-04" }));
  it("Monday-start week of 2026-06-30 spans 2026-06-29..2026-07-05", () =>
    expect(weekRange("2026-06-30", 1)).toEqual({ from: "2026-06-29", to: "2026-07-05" }));
});

describe("monthRange", () => {
  it("30-day month (June)", () =>
    expect(monthRange("2026-06-15")).toEqual({ from: "2026-06-01", to: "2026-06-30" }));
  it("31-day month (July)", () =>
    expect(monthRange("2026-07-22")).toEqual({ from: "2026-07-01", to: "2026-07-31" }));
  it("February non-leap year ends on the 28th", () =>
    expect(monthRange("2026-02-10").to).toBe("2026-02-28"));
  it("February leap year ends on the 29th", () =>
    expect(monthRange("2024-02-10").to).toBe("2024-02-29"));
});

describe("parseWeekend", () => {
  it("parses '5,6'", () => expect(parseWeekend("5,6")).toEqual([5, 6]));
  it("empty string is no weekend", () => expect(parseWeekend("")).toEqual([]));
  it("single day", () => expect(parseWeekend("0")).toEqual([0]));
});

describe("isWeekend", () => {
  it("Friday is a weekend day with [5,6]", () =>
    expect(isWeekend("2026-06-26", [5, 6])).toBe(true));
  it("Saturday is a weekend day with [5,6]", () =>
    expect(isWeekend("2026-06-27", [5, 6])).toBe(true));
  it("Tuesday is not a weekend day with [5,6]", () =>
    expect(isWeekend("2026-06-30", [5, 6])).toBe(false));
});

describe("totalMinutes", () => {
  it("sums closed durations including weekends and ignores nulls", () => {
    const sessions = [
      { work_date: "2026-06-26", duration_minutes: 100 }, // Friday (weekend)
      { work_date: "2026-06-29", duration_minutes: 200 }, // Monday
      { work_date: "2026-06-30", duration_minutes: null }, // open, ignored
    ];
    expect(totalMinutes(sessions)).toBe(300);
  });
  it("empty sessions sum to 0", () => expect(totalMinutes([])).toBe(0));
});

describe("dailyAvg", () => {
  const weekend = [5, 6];
  it("excludes weekend rows and null-duration rows, averages over distinct non-weekend days", () => {
    const sessions = [
      { work_date: "2026-06-29", duration_minutes: 480 }, // Mon
      { work_date: "2026-06-30", duration_minutes: 360 }, // Tue
      { work_date: "2026-06-26", duration_minutes: 500 }, // Fri (weekend) -> excluded
      { work_date: "2026-07-01", duration_minutes: null }, // Wed, open -> excluded
    ];
    expect(dailyAvg(sessions, weekend)).toEqual({
      days: 2,
      totalMinutes: 840,
      avgMinutes: 420,
    });
  });
  it("sums multiple sessions on the same day as one distinct day", () => {
    const sessions = [
      { work_date: "2026-06-30", duration_minutes: 120 },
      { work_date: "2026-06-30", duration_minutes: 180 },
    ];
    expect(dailyAvg(sessions, weekend)).toEqual({
      days: 1,
      totalMinutes: 300,
      avgMinutes: 300,
    });
  });
  it("rounds the average", () => {
    const sessions = [
      { work_date: "2026-06-29", duration_minutes: 100 }, // Mon
      { work_date: "2026-06-30", duration_minutes: 101 }, // Tue
    ];
    // 201 / 2 = 100.5 -> 101
    expect(dailyAvg(sessions, weekend).avgMinutes).toBe(101);
  });
  it("empty -> zeros", () =>
    expect(dailyAvg([], weekend)).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 }));
});

describe("weekBars", () => {
  const weekend = [5, 6];
  it("returns exactly 7 bars in date order from weekFrom with correct shape", () => {
    const sessions = [
      { work_date: "2026-06-29", duration_minutes: 480 }, // Mon
      { work_date: "2026-06-30", duration_minutes: 300 }, // Tue, two sessions
      { work_date: "2026-06-30", duration_minutes: 120 },
      { work_date: "2026-06-26", duration_minutes: 200 }, // Fri (weekend)
      { work_date: "2026-07-01", duration_minutes: null }, // Wed, open -> 0
    ];
    const { bars } = weekBars("2026-06-28", sessions, weekend);
    expect(bars).toHaveLength(7);
    expect(bars.map((b) => b.date)).toEqual([
      "2026-06-28",
      "2026-06-29",
      "2026-06-30",
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
    ]);
    expect(bars[0]).toEqual({
      date: "2026-06-28",
      weekday: 0,
      label: "Sun",
      minutes: 0,
      isWeekend: false,
    });
    // Tuesday: two sessions summed
    expect(bars[2]).toEqual({
      date: "2026-06-30",
      weekday: 2,
      label: "Tue",
      minutes: 420,
      isWeekend: false,
    });
    // Wednesday: null duration -> 0 minutes
    expect(bars[3].minutes).toBe(0);
    // Friday: weekend flag set
    const fri = bars.find((b) => b.date === "2026-07-03");
    expect(fri?.isWeekend).toBe(true);
    expect(fri?.label).toBe("Fri");
  });

  it("computes avg/best/low over NON-weekend worked (minutes>0) days only", () => {
    const sessions = [
      { work_date: "2026-06-29", duration_minutes: 480 }, // Mon
      { work_date: "2026-06-30", duration_minutes: 420 }, // Tue
      { work_date: "2026-07-01", duration_minutes: 300 }, // Wed
      { work_date: "2026-07-03", duration_minutes: 999 }, // Fri (weekend) -> excluded
      { work_date: "2026-06-28", duration_minutes: 0 }, // Sun, zero -> excluded
    ];
    const { avg, best, low } = weekBars("2026-06-28", sessions, weekend);
    // worked = [480, 420, 300] -> avg 400, best 480, low 300
    expect(best).toBe(480);
    expect(low).toBe(300);
    expect(avg).toBe(400);
  });

  it("no worked non-weekend days -> avg/best/low all 0", () => {
    const sessions = [{ work_date: "2026-07-03", duration_minutes: 500 }]; // Friday only
    expect(weekBars("2026-06-28", sessions, weekend)).toMatchObject({
      avg: 0,
      best: 0,
      low: 0,
    });
  });
});
