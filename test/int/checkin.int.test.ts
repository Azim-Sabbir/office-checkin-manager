import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost } from "../../functions/api/checkin";
import { createSession, getOpenSession } from "../../lib/db";
import { workDate, shiftDate } from "../../lib/time";

// checkin computes work_date via workDate(now); seed against the real Dhaka date.
const today = workDate(new Date());
const yesterday = shiftDate(today, -1);

// Production env: test mode off, with a production channel configured.
const prodEnv = { ...env, TEST_MODE: "false", SLACK_CHANNEL_ID: "C_PROD_CH" };

beforeEach(async () => {
  await resetDb();
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function slackReply(ts: string) {
  fetchMock
    .get("https://slack.com")
    .intercept({ path: "/api/chat.postMessage", method: "POST" })
    .reply(200, JSON.stringify({ ok: true, ts }), { headers: { "content-type": "application/json" } });
}

function post(envOverride: any = env) {
  return onRequestPost({ request: new Request("https://x/api/checkin", { method: "POST" }), env: envOverride } as any);
}

describe("POST /api/checkin", () => {
  it("posts to Slack and opens a session", async () => {
    fetchMock
      .get("https://slack.com")
      .intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: true, ts: "1718000000.0001" }), { headers: { "content-type": "application/json" } });

    const res = await post();
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.session.slack_ts).toBe("1718000000.0001");
    expect((await getOpenSession(env.DB))?.id).toBe(body.session.id);
  });

  it("refuses a second check-in with 409", async () => {
    fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: true, ts: "1.1" }), { headers: { "content-type": "application/json" } });
    await post();
    const res = await post(); // no interceptor needed — should short-circuit before Slack
    expect(res.status).toBe(409);
  });

  it("returns 502 and creates no session when Slack fails", async () => {
    fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: false, error: "not_in_channel" }), { headers: { "content-type": "application/json" } });

    const res = await post();
    expect(res.status).toBe(502);
    const body = (await res.json()) as any;
    expect(body.error).toBe("slack_failed");
    expect(await getOpenSession(env.DB)).toBeNull();
  });

  it("(prod) blocks a second sign-in after a closed session today with 409 already_done_today", async () => {
    // Seed a CLOSED session for today directly.
    const s = await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1",
    });
    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(s.id).run();

    // No Slack interceptor — should short-circuit before Slack.
    const res = await post(prodEnv);
    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body.error).toBe("already_done_today");
  });

  it("(test mode) allows a second sign-in after a closed session today", async () => {
    const s = await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1",
    });
    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(s.id).run();

    slackReply("2.2");
    const res = await post(); // test mode (env as-is)
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect((await getOpenSession(env.DB))?.id).toBe(body.session.id);
  });

  it("(prod) signs in despite a stale previous-day open row, abandoning the stale row", async () => {
    const stale = await createSession(env.DB, {
      work_date: yesterday,
      checkin_at: yesterday + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "stale.1",
    });

    slackReply("3.3");
    const res = await post(prodEnv);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.session.work_date).toBe(today);

    // The new today row is the only open session; the stale row is abandoned.
    const openNow = await getOpenSession(env.DB);
    expect(openNow?.id).toBe(body.session.id);
    expect(openNow?.work_date).toBe(today);

    const staleRow = await env.DB.prepare("SELECT status FROM sessions WHERE id=?")
      .bind(stale.id)
      .first<{ status: string }>();
    expect(staleRow?.status).toBe("abandoned");
  });
});
