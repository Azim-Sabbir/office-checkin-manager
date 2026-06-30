import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { resetDb } from "./helpers";
import {
  createSession,
  getOpenSession,
  hasClosedSessionOn,
  abandonSession,
  deleteSessionsOn,
} from "../../lib/db";

beforeEach(resetDb);

function open(work_date: string, slack_ts = "1.1") {
  return createSession(env.DB, {
    work_date,
    checkin_at: work_date + "T03:00:00.000Z",
    checkin_local: "09:00 am",
    slack_ts,
  });
}

describe("state-machine db helpers", () => {
  it("hasClosedSessionOn is true only when a closed session exists for the date", async () => {
    expect(await hasClosedSessionOn(env.DB, "2026-06-29")).toBe(false);

    // An open session does not count as closed.
    const s = await open("2026-06-29");
    expect(await hasClosedSessionOn(env.DB, "2026-06-29")).toBe(false);

    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(s.id).run();
    expect(await hasClosedSessionOn(env.DB, "2026-06-29")).toBe(true);
    // Different date is still false.
    expect(await hasClosedSessionOn(env.DB, "2026-06-28")).toBe(false);
  });

  it("abandonSession flips an open session so getOpenSession returns null", async () => {
    const s = await open("2026-06-29");
    expect((await getOpenSession(env.DB))?.id).toBe(s.id);

    await abandonSession(env.DB, s.id);

    expect(await getOpenSession(env.DB)).toBeNull();
    const row = await env.DB.prepare("SELECT status FROM sessions WHERE id=?").bind(s.id).first<{ status: string }>();
    expect(row?.status).toBe("abandoned");
  });

  it("the per-day unique index rejects a second open session on the same date", async () => {
    await open("2026-06-29", "1.1");
    await expect(open("2026-06-29", "2.2")).rejects.toThrow();
  });

  it("the per-day unique index allows two open sessions on different dates", async () => {
    const a = await open("2026-06-29", "1.1");
    const b = await open("2026-06-30", "2.2");
    expect(a.work_date).toBe("2026-06-29");
    expect(b.work_date).toBe("2026-06-30");
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE status='open'").first<{ c: number }>();
    expect(c?.c).toBe(2);
  });

  it("deleteSessionsOn removes all rows for a date and returns the count", async () => {
    // A row on a different date must survive. Abandon it first so it doesn't
    // collide with the open session we create below (only one open row allowed).
    const other = await open("2026-06-28", "3.3");
    await abandonSession(env.DB, other.id);
    // Two rows for the target date: one abandoned (so we can have a second open), one open.
    const a = await open("2026-06-29", "1.1");
    await abandonSession(env.DB, a.id);
    await open("2026-06-29", "2.2");

    const deleted = await deleteSessionsOn(env.DB, "2026-06-29");
    expect(deleted).toBe(2);

    const remaining = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions").first<{ c: number }>();
    expect(remaining?.c).toBe(1);
  });
});
