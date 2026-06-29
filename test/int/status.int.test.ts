import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestGet } from "../../functions/api/status";
import { createSession, closeSession } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
beforeEach(resetDb);

function get() {
  return onRequestGet({ request: new Request("https://x/api/status"), env } as any);
}

describe("GET /api/status", () => {
  it("reports 'out' with empty last30 when no data", async () => {
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("out");
    expect(body.last30).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 });
  });

  it("reports 'in' when a session is open", async () => {
    await createSession(env.DB, { work_date: "2026-06-29", checkin_at: "2026-06-29T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("in");
    expect(body.open).not.toBeNull();
  });
});
