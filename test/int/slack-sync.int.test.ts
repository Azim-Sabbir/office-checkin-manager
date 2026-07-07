import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestGet as statusGet } from "../../functions/api/status";
import { onRequestPost as checkinPost } from "../../functions/api/checkin";
import { createSession, getSessionsInRange } from "../../lib/db";
import { workDate, dhakaToUtc } from "../../lib/time";

const today = workDate(new Date());
// Message timestamps pinned to Dhaka wall-clock times of *today*.
const tsAt = (hm: string) => (dhakaToUtc(today, hm).getTime() / 1000).toFixed(4);
const TS_IN = tsAt("09:00");
const TS_OUT = tsAt("17:30");

// Production env: single-session-per-day rules apply.
const prodEnv = { ...env, TEST_MODE: "false", SLACK_CHANNEL_ID: "C_PROD_CH" };

beforeEach(async () => {
  await resetDb();
  await env.SETTINGS.delete("checkin_template");
  await env.SETTINGS.delete("checkout_template");
  // Pre-cache the user's Slack id so tests don't need an auth.test interceptor.
  await env.SETTINGS.put("slack_user_id", "U_ME");
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function mockSlack(method: string, response: unknown, bodyMatch?: (p: URLSearchParams) => boolean) {
  const intercept: any = { path: `/api/${method}`, method: "POST" };
  if (bodyMatch) intercept.body = (b: string) => bodyMatch(new URLSearchParams(b));
  fetchMock
    .get("https://slack.com")
    .intercept(intercept)
    .reply(200, JSON.stringify(response), { headers: { "content-type": "application/json" } });
}

function status(envOverride: any = env) {
  return statusGet({ request: new Request("https://x/api/status"), env: envOverride } as any);
}

describe("Slack-history sync", () => {
  it("imports an external sign-in from Slack: status becomes 'in' with a source='slack' row", async () => {
    mockSlack("conversations.history", {
      ok: true,
      messages: [{ type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN }],
    });
    // The imported open session's thread is checked for a sign-out reply: none.
    mockSlack("conversations.replies", { ok: true, messages: [] });

    const res = await status();
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.slackSync).toBe(true);
    expect(body.open.source).toBe("slack");
    expect(body.open.slack_ts).toBe(TS_IN);
  });

  it("imports an external sign-in + threaded sign-out as a completed session (prod: done)", async () => {
    mockSlack("conversations.history", {
      ok: true,
      messages: [{ type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN }],
    });
    mockSlack("conversations.replies", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN },
        { type: "message", user: "U_ME", text: "signing out at 05:30 pm", ts: TS_OUT, thread_ts: TS_IN },
      ],
    });

    const res = await status(prodEnv);
    const body = (await res.json()) as any;
    expect(body.status).toBe("done");

    const rows = await getSessionsInRange(env.DB, today, today);
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe("closed");
    expect(rows[0].source).toBe("slack");
    expect(rows[0].duration_minutes).toBe(510); // 09:00 → 17:30
  });

  it("does not re-import the app's own post (dedup by slack_ts)", async () => {
    const mine = await createSession(env.DB, {
      work_date: today,
      checkin_at: dhakaToUtc(today, "09:00").toISOString(),
      checkin_local: "09:00 am",
      slack_ts: TS_IN,
    });
    mockSlack("conversations.history", {
      ok: true,
      messages: [{ type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN }],
    });
    // Open session's thread is checked for a hand sign-out: none.
    mockSlack("conversations.replies", { ok: true, messages: [] });

    const res = await status();
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.open.id).toBe(mine.id);
    expect((await getSessionsInRange(env.DB, today, today)).length).toBe(1);
  });

  it("closes the app's open session when a hand-typed sign-out reply exists in its thread", async () => {
    await createSession(env.DB, {
      work_date: today,
      checkin_at: dhakaToUtc(today, "09:00").toISOString(),
      checkin_local: "09:00 am",
      slack_ts: TS_IN,
    });
    mockSlack("conversations.history", {
      ok: true,
      messages: [{ type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN }],
    });
    mockSlack("conversations.replies", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN },
        { type: "message", user: "U_ME", text: "signing out at 05:30 pm", ts: TS_OUT, thread_ts: TS_IN },
      ],
    });

    const res = await status(prodEnv);
    const body = (await res.json()) as any;
    expect(body.status).toBe("done");

    const rows = await getSessionsInRange(env.DB, today, today);
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe("closed");
    expect(rows[0].duration_minutes).toBe(510);
  });

  it("closes the app's open session when the hand-typed sign-out is a broadcast reply (thread_broadcast)", async () => {
    // broadcast_signout on: the sign-out reply is also pushed to the channel,
    // so Slack tags it subtype:"thread_broadcast" in BOTH history and replies.
    await createSession(env.DB, {
      work_date: today,
      checkin_at: dhakaToUtc(today, "09:00").toISOString(),
      checkin_local: "09:00 am",
      slack_ts: TS_IN,
    });
    mockSlack("conversations.history", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing out at 05:30 pm", ts: TS_OUT, thread_ts: TS_IN, subtype: "thread_broadcast" },
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN },
      ],
    });
    mockSlack("conversations.replies", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN },
        { type: "message", user: "U_ME", text: "signing out at 05:30 pm", ts: TS_OUT, thread_ts: TS_IN, subtype: "thread_broadcast" },
      ],
    });

    const res = await status(prodEnv);
    const body = (await res.json()) as any;
    expect(body.status).toBe("done");

    const rows = await getSessionsInRange(env.DB, today, today);
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe("closed");
    expect(rows[0].duration_minutes).toBe(510);
  });

  it("degrades silently when the token lacks read scope: slackSync=false, DB state still served", async () => {
    mockSlack("conversations.history", { ok: false, error: "missing_scope" });

    const res = await status();
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.slackSync).toBe(false);
    expect(body.status).toBe("out");
  });

  it("caches the user id from auth.test in KV on first sync", async () => {
    await env.SETTINGS.delete("slack_user_id");
    mockSlack("auth.test", { ok: true, user_id: "U_ME" });
    mockSlack("conversations.history", { ok: true, messages: [] });

    const res = await status();
    expect(((await res.json()) as any).slackSync).toBe(true);
    expect(await env.SETTINGS.get("slack_user_id")).toBe("U_ME");
  });

  it("blocks /api/checkin with 409 when an external sign-in exists (never double-posts)", async () => {
    mockSlack("conversations.history", {
      ok: true,
      messages: [{ type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN }],
    });
    mockSlack("conversations.replies", { ok: true, messages: [] });
    // No chat.postMessage interceptor: posting would fail the test.

    const res = await checkinPost({
      request: new Request("https://x/api/checkin", { method: "POST" }),
      env: prodEnv,
    } as any);
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error).toBe("already_checked_in");
  });

  it("imports a NEW external sign-in even when the day already has closed sessions", async () => {
    // A finished app session earlier today — its message ts is known to the DB.
    await env.DB.prepare(
      `INSERT INTO sessions (work_date, checkin_at, checkin_local, slack_ts, checkout_at, checkout_local, duration_minutes, status, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'closed', 'auto')`
    )
      .bind(
        today,
        dhakaToUtc(today, "09:00").toISOString(),
        "09:00 am",
        TS_IN,
        dhakaToUtc(today, "09:30").toISOString(),
        "09:30 am",
        30
      )
      .run();

    // Later, a hand-typed sign-in appears in the channel (unknown ts).
    const TS_IN2 = tsAt("11:31");
    mockSlack("conversations.history", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing in at 11:31 am", ts: TS_IN2 },
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: TS_IN },
      ],
    });
    mockSlack("conversations.replies", { ok: true, messages: [] });

    const res = await status();
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.open.slack_ts).toBe(TS_IN2);
    expect(body.open.source).toBe("slack");
    expect((await getSessionsInRange(env.DB, today, today)).length).toBe(2);
  });

  it("matches custom wording templates from settings, not just the defaults", async () => {
    await env.SETTINGS.put("checkin_template", "good morning, in at {time}");
    mockSlack("conversations.history", {
      ok: true,
      messages: [
        { type: "message", user: "U_ME", text: "signing in at 09:00 am", ts: tsAt("08:00") },
        { type: "message", user: "U_ME", text: "good morning, in at 09:00 am", ts: TS_IN },
      ],
    });
    mockSlack("conversations.replies", { ok: true, messages: [] });

    const res = await status();
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.open.slack_ts).toBe(TS_IN);
  });
});
