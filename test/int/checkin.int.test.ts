import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost } from "../../functions/api/checkin";
import { getOpenSession } from "../../lib/db";

beforeEach(async () => {
  await resetDb();
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function post() {
  return onRequestPost({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);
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
});
