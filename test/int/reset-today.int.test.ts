import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost } from "../../functions/api/reset-today";
import { createSession, getSessionsInRange } from "../../lib/db";
import { workDate } from "../../lib/time";

const today = workDate(new Date());

beforeEach(resetDb);

function post() {
  return onRequestPost({ request: new Request("https://x/api/reset-today", { method: "POST" }), env } as any);
}

describe("POST /api/reset-today", () => {
  it("deletes today's rows (open + closed) and reports status out — no Slack", async () => {
    // One closed + one open for today. Only one open row may exist at a time,
    // so create-then-close before opening the second.
    const first = await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1.1",
    });
    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(first.id).run();
    await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T04:00:00.000Z",
      checkin_local: "10:00 am",
      slack_ts: "2.2",
    });

    const res = await post();
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.status).toBe("out");
    expect(body.deleted).toBeGreaterThanOrEqual(2);

    expect(await getSessionsInRange(env.DB, today, today)).toEqual([]);
  });

  it("reports deleted=0 when there is nothing for today", async () => {
    const res = await post();
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.deleted).toBe(0);
    expect(body.status).toBe("out");
  });
});
