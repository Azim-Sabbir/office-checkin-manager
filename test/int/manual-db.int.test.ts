import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { resetDb } from "./helpers";
import {
  createSession,
  getOpenSessionOn,
  insertCompletedSession,
} from "../../lib/db";

beforeEach(resetDb);

function open(work_date: string, source?: string) {
  return createSession(env.DB, {
    work_date,
    checkin_at: work_date + "T03:00:00.000Z",
    checkin_local: "09:00 am",
    slack_ts: "",
    source,
  });
}

describe("manual db helpers", () => {
  it("getOpenSessionOn returns the open row for a given date and null otherwise", async () => {
    const a = await open("2026-06-29");
    await open("2026-06-28");

    const found = await getOpenSessionOn(env.DB, "2026-06-29");
    expect(found?.id).toBe(a.id);
    expect(found?.work_date).toBe("2026-06-29");

    // No open row on this date.
    expect(await getOpenSessionOn(env.DB, "2026-06-27")).toBeNull();
  });

  it("getOpenSessionOn ignores non-open rows on the same date", async () => {
    const a = await open("2026-06-29");
    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(a.id).run();
    expect(await getOpenSessionOn(env.DB, "2026-06-29")).toBeNull();
  });

  it("insertCompletedSession stores a closed row with source='manual' and the right fields", async () => {
    const row = await insertCompletedSession(env.DB, {
      work_date: "2026-06-29",
      checkin_at: "2026-06-29T03:11:00.000Z",
      checkin_local: "09:11 am",
      slack_ts: "",
      checkout_at: "2026-06-29T11:05:00.000Z",
      checkout_local: "05:05 pm",
      duration_minutes: 474,
      source: "manual",
    });

    expect(row.status).toBe("closed");
    expect(row.source).toBe("manual");
    expect(row.work_date).toBe("2026-06-29");
    expect(row.checkin_local).toBe("09:11 am");
    expect(row.checkout_local).toBe("05:05 pm");
    expect(row.duration_minutes).toBe(474);
    expect(row.slack_ts).toBe("");

    // Persisted as expected.
    const stored = await env.DB.prepare("SELECT * FROM sessions WHERE id=?").bind(row.id).first<{
      status: string;
      source: string;
      duration_minutes: number;
    }>();
    expect(stored?.status).toBe("closed");
    expect(stored?.source).toBe("manual");
    expect(stored?.duration_minutes).toBe(474);
  });

  it("createSession defaults source='auto' and accepts 'manual'", async () => {
    const auto = await open("2026-06-29");
    expect(auto.source).toBe("auto");

    const manual = await open("2026-06-28", "manual");
    expect(manual.source).toBe("manual");
  });

  it("the per-day index rejects two opens on the same date but allows different dates", async () => {
    await open("2026-06-29");
    // Same date → rejected.
    await expect(open("2026-06-29")).rejects.toThrow();

    // Different date → allowed.
    const other = await open("2026-06-30");
    expect(other.work_date).toBe("2026-06-30");

    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE status='open'").first<{ c: number }>();
    expect(c?.c).toBe(2);
  });
});
