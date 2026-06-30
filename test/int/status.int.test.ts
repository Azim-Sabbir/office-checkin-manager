import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { resetDb } from "./helpers";
import { onRequestGet } from "../../functions/api/status";
import { createSession } from "../../lib/db";
import { workDate, shiftDate } from "../../lib/time";

beforeEach(resetDb);

// status uses the REAL current date via new Date(); seed against today's Dhaka date.
const today = workDate(new Date());
const yesterday = shiftDate(today, -1);

function get(envOverride: any = env) {
  return onRequestGet({ request: new Request("https://x/api/status"), env: envOverride } as any);
}

describe("GET /api/status", () => {
  it("reports 'out' with empty last30 when no data", async () => {
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("out");
    expect(body.last30).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 });
  });

  it("reports 'in' when a session is open today", async () => {
    await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1",
    });
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("in");
    expect(body.open).not.toBeNull();
    expect(body.staleOpen).toBeNull();
  });

  it("returns testMode true by default and false when TEST_MODE='false'", async () => {
    const onBody = (await (await get()).json()) as any;
    expect(onBody.testMode).toBe(true);

    const prodEnv = { ...env, TEST_MODE: "false", SLACK_CHANNEL_ID: "C_PROD_CH" };
    const offBody = (await (await get(prodEnv)).json()) as any;
    expect(offBody.testMode).toBe(false);
  });

  it("reports 'out' with staleOpen when the only open session is a previous day", async () => {
    await createSession(env.DB, {
      work_date: yesterday,
      checkin_at: yesterday + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1",
    });
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("out");
    expect(body.open).toBeNull();
    expect(body.staleOpen).not.toBeNull();
    expect(body.staleOpen.work_date).toBe(yesterday);
  });

  it("reports 'done' in production after closing today's session, but 'out' in test mode", async () => {
    const s = await createSession(env.DB, {
      work_date: today,
      checkin_at: today + "T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1",
    });
    await env.DB.prepare("UPDATE sessions SET status='closed' WHERE id=?").bind(s.id).run();

    const testBody = (await (await get()).json()) as any;
    expect(testBody.status).toBe("out"); // test mode never reaches DONE

    const prodEnv = { ...env, TEST_MODE: "false", SLACK_CHANNEL_ID: "C_PROD_CH" };
    const prodBody = (await (await get(prodEnv)).json()) as any;
    expect(prodBody.status).toBe("done");
  });
});
