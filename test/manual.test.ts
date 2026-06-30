import { describe, it, expect } from "vitest";
import { validateManual } from "../lib/manual";

const today = "2026-06-30";

describe("validateManual", () => {
  it("accepts a check-in happy path", () => {
    expect(validateManual({ mode: "checkin", date: "2026-06-30", checkinTime: "09:11", today })).toEqual({
      ok: true,
      mode: "checkin",
    });
  });

  it("accepts a check-out happy path", () => {
    expect(validateManual({ mode: "checkout", date: "2026-06-30", checkoutTime: "18:05", today })).toEqual({
      ok: true,
      mode: "checkout",
    });
  });

  it("accepts a full-workday happy path", () => {
    expect(
      validateManual({ mode: "fullday", date: "2026-06-15", checkinTime: "09:00", checkoutTime: "18:00", today })
    ).toEqual({ ok: true, mode: "fullday" });
  });

  it("rejects a future date", () => {
    expect(validateManual({ mode: "checkin", date: "2026-07-01", checkinTime: "09:00", today })).toEqual({
      ok: false,
      error: "invalid_date",
    });
  });

  it("rejects a date more than 30 days ago", () => {
    // today-30 = 2026-05-31; one day earlier is out of range.
    expect(validateManual({ mode: "checkin", date: "2026-05-30", checkinTime: "09:00", today })).toEqual({
      ok: false,
      error: "invalid_date",
    });
  });

  it("accepts the boundary date exactly 30 days ago", () => {
    expect(validateManual({ mode: "checkin", date: "2026-05-31", checkinTime: "09:00", today })).toEqual({
      ok: true,
      mode: "checkin",
    });
  });

  it("rejects a malformed date string", () => {
    expect(validateManual({ mode: "checkin", date: "2026-6-30", checkinTime: "09:00", today })).toEqual({
      ok: false,
      error: "invalid_date",
    });
  });

  it("rejects a malformed HH:MM time", () => {
    expect(validateManual({ mode: "checkin", date: "2026-06-30", checkinTime: "9:5", today })).toEqual({
      ok: false,
      error: "invalid_time",
    });
  });

  it("rejects an out-of-bounds hour", () => {
    expect(validateManual({ mode: "checkin", date: "2026-06-30", checkinTime: "24:00", today })).toEqual({
      ok: false,
      error: "invalid_time",
    });
  });

  it("rejects a missing required check-in time", () => {
    expect(validateManual({ mode: "checkin", date: "2026-06-30", today })).toEqual({
      ok: false,
      error: "missing_time",
    });
  });

  it("rejects a missing required check-out time", () => {
    expect(validateManual({ mode: "checkout", date: "2026-06-30", today })).toEqual({
      ok: false,
      error: "missing_time",
    });
  });

  it("rejects a missing time in full-workday mode", () => {
    expect(validateManual({ mode: "fullday", date: "2026-06-30", checkinTime: "09:00", today })).toEqual({
      ok: false,
      error: "missing_time",
    });
  });

  it("rejects full-workday when checkout <= checkin", () => {
    expect(
      validateManual({ mode: "fullday", date: "2026-06-30", checkinTime: "18:00", checkoutTime: "09:00", today })
    ).toEqual({ ok: false, error: "invalid_range" });
  });

  it("rejects full-workday when checkout equals checkin", () => {
    expect(
      validateManual({ mode: "fullday", date: "2026-06-30", checkinTime: "09:00", checkoutTime: "09:00", today })
    ).toEqual({ ok: false, error: "invalid_range" });
  });

  it("rejects an unknown mode", () => {
    expect(validateManual({ mode: "lunch", date: "2026-06-30", today })).toEqual({
      ok: false,
      error: "invalid_mode",
    });
  });
});
