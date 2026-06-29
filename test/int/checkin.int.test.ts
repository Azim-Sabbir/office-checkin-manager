import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestPost } from "../../functions/api/checkin";
import { getOpenSession } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}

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
});
