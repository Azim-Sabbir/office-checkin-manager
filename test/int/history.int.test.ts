import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestGet } from "../../functions/api/history";
import { createSession, closeSession } from "../../lib/db";

beforeEach(resetDb);

function get(qs: string) {
  return onRequestGet({ request: new Request("https://x/api/history" + qs), env } as any);
}

describe("GET /api/history", () => {
  it("400 on missing/invalid range", async () => {
    expect((await get("")).status).toBe(400);
    expect((await get("?from=bad&to=2026-06-29")).status).toBe(400);
  });

  it("400 on a reversed range", async () => {
    expect((await get("?from=2026-12-01&to=2026-01-01")).status).toBe(400);
  });

  it("returns sessions + summary for a range", async () => {
    for (const d of ["2026-06-28", "2026-06-29"]) {
      const s = await createSession(env.DB, { work_date: d, checkin_at: d + "T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
      await closeSession(env.DB, s.id, { checkout_at: d + "T11:00:00Z", checkout_local: "05:00 pm", duration_minutes: 480 });
    }
    const body = (await (await get("?from=2026-06-28&to=2026-06-29")).json()) as any;
    expect(body.sessions).toHaveLength(2);
    expect(body.summary).toEqual({ days: 2, totalMinutes: 960, avgMinutes: 480 });
  });
});
