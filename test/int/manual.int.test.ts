import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestPost } from "../../functions/api/manual";
import { createSession, getOpenSessionOn } from "../../lib/db";

// A fixed date well within the [today-30, today] window relative to 2026-06-30.
const DATE = "2026-06-29";

beforeEach(async () => {
  await resetDb();
  await env.SETTINGS.delete("checkin_template");
  await env.SETTINGS.delete("checkout_template");
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function slackReply(ts: string, bodyMatch?: (b: string) => boolean) {
  const intercept: any = { path: "/api/chat.postMessage", method: "POST" };
  if (bodyMatch) intercept.body = bodyMatch;
  fetchMock
    .get("https://slack.com")
    .intercept(intercept)
    .reply(200, JSON.stringify({ ok: true, ts }), { headers: { "content-type": "application/json" } });
}

function post(body: unknown, envOverride: any = env) {
  return onRequestPost({
    request: new Request("https://x/api/manual", { method: "POST", body: JSON.stringify(body) }),
    env: envOverride,
  } as any);
}

describe("POST /api/manual", () => {
  it("checkin adjust-only: no Slack, saves a manual open row with empty slack_ts", async () => {
    // No interceptor registered: any Slack call would fail the afterEach assertion.
    const res = await post({ mode: "checkin", date: DATE, checkinTime: "09:11", sendSlack: false });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.session.source).toBe("manual");
    expect(body.session.slack_ts).toBe("");
    expect(body.session.status).toBe("open");
    expect(body.session.checkin_local).toBe("09:11 am");

    const open = await getOpenSessionOn(env.DB, DATE);
    expect(open?.id).toBe(body.session.id);
  });

  it("checkin send-to-slack: posts with the chosen time and saves slack_ts", async () => {
    slackReply("700.1", (b) => new URLSearchParams(b).get("text")?.includes("09:11 am") ?? false);

    const res = await post({ mode: "checkin", date: DATE, checkinTime: "09:11", sendSlack: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.session.slack_ts).toBe("700.1");
    expect(body.session.source).toBe("manual");
  });

  it("checkin: 409 already_checked_in when an open row exists on that date", async () => {
    await createSession(env.DB, {
      work_date: DATE,
      checkin_at: DATE + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "",
      source: "manual",
    });
    // No interceptor: should short-circuit before Slack.
    const res = await post({ mode: "checkin", date: DATE, checkinTime: "10:00", sendSlack: true });
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe("already_checked_in");
  });

  it("checkout adjust-only: closes the open manual row with the right duration", async () => {
    await createSession(env.DB, {
      work_date: DATE,
      checkin_at: "2026-06-29T03:11:00.000Z", // 09:11 Dhaka
      checkin_local: "09:11 am",
      slack_ts: "",
      source: "manual",
    });

    // No interceptor: no Slack call expected.
    const res = await post({ mode: "checkout", date: DATE, checkoutTime: "17:11", sendSlack: false });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.session.status).toBe("closed");
    expect(body.session.checkout_local).toBe("05:11 pm");
    expect(body.session.duration_minutes).toBe(8 * 60); // 09:11 -> 17:11 = 480 min

    expect(await getOpenSessionOn(env.DB, DATE)).toBeNull();
  });

  it("checkout: 409 not_checked_in when no open row on that date", async () => {
    const res = await post({ mode: "checkout", date: DATE, checkoutTime: "17:00", sendSlack: false });
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe("not_checked_in");
  });

  it("checkout: 400 invalid_range when checkout is before checkin", async () => {
    await createSession(env.DB, {
      work_date: DATE,
      checkin_at: "2026-06-29T11:00:00.000Z", // 17:00 Dhaka
      checkin_local: "05:00 pm",
      slack_ts: "",
      source: "manual",
    });
    const res = await post({ mode: "checkout", date: DATE, checkoutTime: "09:00", sendSlack: false });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe("invalid_range");
    // Row stays open.
    expect(await getOpenSessionOn(env.DB, DATE)).not.toBeNull();
  });

  it("fullday adjust-only: replaces existing rows and inserts one closed manual row", async () => {
    const seeded = await createSession(env.DB, {
      work_date: DATE,
      checkin_at: DATE + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "",
      source: "auto",
    });

    const res = await post({
      mode: "fullday",
      date: DATE,
      checkinTime: "09:11",
      checkoutTime: "17:11",
      sendSlack: false,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.session.status).toBe("closed");
    expect(body.session.source).toBe("manual");
    expect(body.session.duration_minutes).toBe(480);
    expect(body.session.slack_ts).toBe("");

    // Seeded row is gone.
    const gone = await env.DB.prepare("SELECT id FROM sessions WHERE id=?").bind(seeded.id).first();
    expect(gone).toBeNull();

    // Exactly one row for that date, and it's the new closed one.
    const rows = await env.DB.prepare("SELECT * FROM sessions WHERE work_date=?").bind(DATE).all();
    expect(rows.results?.length).toBe(1);
    expect((rows.results?.[0] as any).id).toBe(body.session.id);
  });

  it("fullday send-to-slack: posts sign-in then a sign-out threaded on the first ts", async () => {
    // First post: sign-in -> ts 800.1
    slackReply("800.1", (b) => new URLSearchParams(b).get("thread_ts") === null);
    // Second post: sign-out, threaded on 800.1
    slackReply("800.2", (b) => new URLSearchParams(b).get("thread_ts") === "800.1");

    const res = await post({
      mode: "fullday",
      date: DATE,
      checkinTime: "09:11",
      checkoutTime: "17:11",
      sendSlack: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.session.slack_ts).toBe("800.1");
    expect(body.session.status).toBe("closed");
  });

  it("validation passthrough: invalid range on fullday → 400 invalid_range, no row", async () => {
    const res = await post({
      mode: "fullday",
      date: DATE,
      checkinTime: "17:00",
      checkoutTime: "09:00",
      sendSlack: false,
    });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe("invalid_range");

    const rows = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions").first<{ c: number }>();
    expect(rows?.c).toBe(0);
  });

  it("validation passthrough: bad time → 400 invalid_time", async () => {
    const res = await post({ mode: "checkin", date: DATE, checkinTime: "25:99", sendSlack: false });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe("invalid_time");
  });

  it("validation passthrough: future date → 400 invalid_date", async () => {
    const res = await post({ mode: "checkin", date: "2099-01-01", checkinTime: "09:00", sendSlack: false });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe("invalid_date");
  });

  it("Slack failure on a send-to-slack checkin → 502 and no row created", async () => {
    fetchMock
      .get("https://slack.com")
      .intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: false, error: "not_in_channel" }), {
        headers: { "content-type": "application/json" },
      });

    const res = await post({ mode: "checkin", date: DATE, checkinTime: "09:11", sendSlack: true });
    expect(res.status).toBe(502);
    expect((await res.json() as any).error).toBe("slack_failed");

    expect(await getOpenSessionOn(env.DB, DATE)).toBeNull();
  });

  it("Slack failure on a send-to-slack fullday → 502, existing row preserved, no new row", async () => {
    // Seed a valid existing closed row for the date (history that must survive a failed post).
    const seeded = await env.DB.prepare(
      `INSERT INTO sessions (work_date, checkin_at, checkin_local, slack_ts, checkout_at, checkout_local, duration_minutes, status, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'closed', ?) RETURNING *`
    )
      .bind(
        DATE,
        DATE + "T03:00:00.000Z",
        "09:00 am",
        "",
        DATE + "T11:00:00.000Z",
        "05:00 pm",
        480,
        "auto"
      )
      .first<any>();

    // The FIRST (sign-in) post fails: Slack returns ok:false.
    fetchMock
      .get("https://slack.com")
      .intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: false, error: "not_in_channel" }), {
        headers: { "content-type": "application/json" },
      });

    const res = await post({
      mode: "fullday",
      date: DATE,
      checkinTime: "09:11",
      checkoutTime: "17:11",
      sendSlack: true,
    });
    expect(res.status).toBe(502);
    expect((await res.json() as any).error).toBe("slack_failed");

    // (b) The seeded row STILL EXISTS — history was not destroyed.
    const stillThere = await env.DB.prepare("SELECT * FROM sessions WHERE id=?")
      .bind(seeded.id)
      .first();
    expect(stillThere).not.toBeNull();

    // (c) No new row was inserted for that date beyond the seed.
    const rows = await env.DB.prepare("SELECT * FROM sessions WHERE work_date=?").bind(DATE).all();
    expect(rows.results?.length).toBe(1);
    expect((rows.results?.[0] as any).id).toBe(seeded.id);
  });
});
