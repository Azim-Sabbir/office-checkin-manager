import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
// Vite raw import keeps the test schema in sync with the real migration.
import schema from "../../migrations/0001_init.sql?raw";
import { getOpenSession, createSession, closeSession, getSessionsInRange } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) {
    await env.DB.prepare(stmt).run();
  }
}

beforeEach(resetDb);

describe("db helpers", () => {
  it("creates an open session and finds it", async () => {
    const created = await createSession(env.DB, {
      work_date: "2026-06-29",
      checkin_at: "2026-06-29T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1.1",
    });
    expect(created.status).toBe("open");
    const open = await getOpenSession(env.DB);
    expect(open?.id).toBe(created.id);
  });

  it("closes a session with duration", async () => {
    const s = await createSession(env.DB, {
      work_date: "2026-06-29",
      checkin_at: "2026-06-29T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1.1",
    });
    const closed = await closeSession(env.DB, s.id, {
      checkout_at: "2026-06-29T11:00:00.000Z",
      checkout_local: "05:00 pm",
      duration_minutes: 480,
    });
    expect(closed.status).toBe("closed");
    expect(closed.duration_minutes).toBe(480);
    expect(await getOpenSession(env.DB)).toBeNull();
  });

  it("queries a date range inclusive", async () => {
    for (const d of ["2026-06-27", "2026-06-28", "2026-06-29"]) {
      const s = await createSession(env.DB, { work_date: d, checkin_at: d + "T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
      await closeSession(env.DB, s.id, { checkout_at: d + "T11:00:00Z", checkout_local: "05:00 pm", duration_minutes: 480 });
    }
    const rows = await getSessionsInRange(env.DB, "2026-06-28", "2026-06-29");
    expect(rows.map((r) => r.work_date)).toEqual(["2026-06-29", "2026-06-28"]);
  });
});
