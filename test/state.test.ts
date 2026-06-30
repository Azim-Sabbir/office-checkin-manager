import { describe, it, expect } from "vitest";
import { deriveStatus, canCheckIn } from "../lib/state";

const today = "2026-06-30";
const openToday = { work_date: today };
const openStale = { work_date: "2026-06-29" };

describe("deriveStatus", () => {
  it("IN when there is an open session today", () => {
    expect(deriveStatus({ open: openToday, today, hasClosedToday: false, testMode: false }))
      .toEqual({ state: "in", todayOpen: true, staleOpen: false });
  });
  it("DONE when closed today and not test mode", () => {
    expect(deriveStatus({ open: null, today, hasClosedToday: true, testMode: false }).state).toBe("done");
  });
  it("OUT (not DONE) when closed today but test mode on", () => {
    expect(deriveStatus({ open: null, today, hasClosedToday: true, testMode: true }).state).toBe("out");
  });
  it("OUT today with staleOpen flag when only open session is from a previous day", () => {
    expect(deriveStatus({ open: openStale, today, hasClosedToday: false, testMode: false }))
      .toEqual({ state: "out", todayOpen: false, staleOpen: true });
  });
});

describe("canCheckIn", () => {
  it("blocks a second check-in while open today", () => {
    expect(canCheckIn({ open: openToday, today, hasClosedToday: false, testMode: false }))
      .toEqual({ allowed: false, reason: "already_checked_in" });
  });
  it("blocks a second sign-in after DONE in production", () => {
    expect(canCheckIn({ open: null, today, hasClosedToday: true, testMode: false }))
      .toEqual({ allowed: false, reason: "already_done_today" });
  });
  it("allows repeated sign-ins in test mode even after closing", () => {
    expect(canCheckIn({ open: null, today, hasClosedToday: true, testMode: true }))
      .toEqual({ allowed: true });
  });
  it("allows sign-in and abandons a stale previous-day open session", () => {
    expect(canCheckIn({ open: openStale, today, hasClosedToday: false, testMode: false }))
      .toEqual({ allowed: true, abandonStale: true });
  });
});
