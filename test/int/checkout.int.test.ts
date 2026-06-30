import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost as checkin } from "../../functions/api/checkin";
import { onRequestPost as checkout } from "../../functions/api/checkout";
import { createSession, getOpenSession } from "../../lib/db";
import { workDate, shiftDate } from "../../lib/time";

const today = workDate(new Date());
const yesterday = shiftDate(today, -1);

beforeEach(async () => {
  await resetDb();
  await env.SETTINGS.delete("broadcast_signout");
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function slackReply(ts: string) {
  fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
    .reply(200, JSON.stringify({ ok: true, ts }), { headers: { "content-type": "application/json" } });
}

describe("POST /api/checkout", () => {
  it("409 when not checked in", async () => {
    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(409);
  });

  it("threads the reply on the sign-in ts and closes the session", async () => {
    slackReply("100.1"); // for check-in
    await checkin({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);

    // Assert checkout sends thread_ts = the sign-in ts
    fetchMock.get("https://slack.com").intercept({
      path: "/api/chat.postMessage", method: "POST",
      body: (b) => new URLSearchParams(b).get("thread_ts") === "100.1",
    }).reply(200, JSON.stringify({ ok: true, ts: "100.2" }), { headers: { "content-type": "application/json" } });

    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("out");
    expect(body.session.status).toBe("closed");
    expect(body.session.duration_minutes).toBeGreaterThanOrEqual(0);
  });

  it("returns 502 and leaves the session open when Slack fails", async () => {
    slackReply("100.1"); // for check-in
    await checkin({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);

    fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: false, error: "not_in_channel" }), { headers: { "content-type": "application/json" } });

    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(502);
    const body = (await res.json()) as any;
    expect(body.error).toBe("slack_failed");

    const open = await getOpenSession(env.DB);
    expect(open).not.toBeNull();
    expect(open?.status).toBe("open");
  });

  it("409 not_checked_in when the only open session is a stale previous day", async () => {
    await createSession(env.DB, {
      work_date: yesterday,
      checkin_at: yesterday + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "stale.1",
    });
    // No Slack interceptor — should short-circuit before Slack.
    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body.error).toBe("not_checked_in");
  });

  it("sends reply_broadcast=true when broadcast_signout setting is 'true'", async () => {
    await env.SETTINGS.put("broadcast_signout", "true");

    slackReply("100.1"); // for check-in
    await checkin({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);

    // Assert the checkout body carries reply_broadcast=true.
    fetchMock.get("https://slack.com").intercept({
      path: "/api/chat.postMessage", method: "POST",
      body: (b) => new URLSearchParams(b).get("reply_broadcast") === "true",
    }).reply(200, JSON.stringify({ ok: true, ts: "100.2" }), { headers: { "content-type": "application/json" } });

    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(200);
  });
});
