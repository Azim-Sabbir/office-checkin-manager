import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost as checkin } from "../../functions/api/checkin";
import { onRequestPost as checkout } from "../../functions/api/checkout";
import { getOpenSession } from "../../lib/db";

beforeEach(async () => { await resetDb(); fetchMock.activate(); fetchMock.disableNetConnect(); });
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
});
