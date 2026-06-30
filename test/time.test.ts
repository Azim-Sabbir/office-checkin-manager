import { describe, it, expect } from "vitest";
import { dhakaParts, workDate, formatTime12, localTime, minutesBetween, shiftDate, dhakaToUtc, formatHM12 } from "../lib/time";

describe("time helpers (Dhaka = UTC+6)", () => {
  it("converts a UTC instant to Dhaka date/time parts", () => {
    const p = dhakaParts(new Date("2026-06-29T03:00:00Z")); // +6 => 09:00
    expect(p).toEqual({ date: "2026-06-29", hour: 9, minute: 0 });
  });

  it("rolls into the next Dhaka day after 18:00 UTC", () => {
    expect(workDate(new Date("2026-06-29T20:00:00Z"))).toBe("2026-06-30"); // 02:00 next day
  });

  it("formats 12-hour clock with am/pm", () => {
    expect(formatTime12(9, 0)).toBe("09:00 am");
    expect(formatTime12(18, 10)).toBe("06:10 pm");
    expect(formatTime12(0, 0)).toBe("12:00 am");
    expect(formatTime12(12, 5)).toBe("12:05 pm");
  });

  it("localTime composes parts + format", () => {
    expect(localTime(new Date("2026-06-29T12:30:00Z"))).toBe("06:30 pm");
  });

  it("minutesBetween rounds and floors at zero", () => {
    const a = new Date("2026-06-29T03:00:00Z");
    const b = new Date("2026-06-29T11:30:00Z");
    expect(minutesBetween(a, b)).toBe(510);
    expect(minutesBetween(b, a)).toBe(0);
  });

  it("shiftDate moves a YYYY-MM-DD string by N days", () => {
    expect(shiftDate("2026-06-29", -29)).toBe("2026-05-31");
    expect(shiftDate("2026-06-29", 1)).toBe("2026-06-30");
  });

  it("dhakaToUtc converts a Dhaka local date+time to the UTC instant", () => {
    expect(dhakaToUtc("2026-06-30", "09:11").toISOString()).toBe("2026-06-30T03:11:00.000Z");
  });

  it("formatHM12 formats a 24h HH:MM string as 12-hour am/pm", () => {
    expect(formatHM12("09:11")).toBe("09:11 am");
    expect(formatHM12("18:05")).toBe("06:05 pm");
    expect(formatHM12("00:00")).toBe("12:00 am");
  });
});
