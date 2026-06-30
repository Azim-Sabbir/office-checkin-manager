import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { onRequestGet, onRequestPut } from "../../functions/api/settings";

beforeEach(async () => {
  await env.SETTINGS.delete("checkin_template");
  await env.SETTINGS.delete("checkout_template");
  await env.SETTINGS.delete("broadcast_signout");
  await env.SETTINGS.delete("target_minutes");
  await env.SETTINGS.delete("weekend_days");
  await env.SETTINGS.delete("week_start");
});

const get = async () =>
  (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;

const put = async (payload: Record<string, unknown>) =>
  onRequestPut({
    request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify(payload) }),
    env,
  } as any);

describe("settings", () => {
  it("returns defaults when unset", async () => {
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.checkin_template).toBe("signing in at {time}");
    expect(body.checkout_template).toBe("signing out at {time}");
  });

  it("persists updates", async () => {
    await onRequestPut({
      request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify({ checkin_template: "sign in {time}" }) }),
      env,
    } as any);
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.checkin_template).toBe("sign in {time}");
  });

  it("rejects an oversized template and keeps the default", async () => {
    await onRequestPut({
      request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify({ checkin_template: "x".repeat(201) }) }),
      env,
    } as any);
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.checkin_template).toBe("signing in at {time}");
  });

  it("broadcast_signout defaults to 'false' and round-trips 'true'", async () => {
    const before = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(before.broadcast_signout).toBe("false");

    await onRequestPut({
      request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify({ broadcast_signout: "true" }) }),
      env,
    } as any);
    const after = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(after.broadcast_signout).toBe("true");
  });

  it("rejects an invalid broadcast_signout value and keeps the prior value", async () => {
    await env.SETTINGS.put("broadcast_signout", "true");
    await onRequestPut({
      request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify({ broadcast_signout: "maybe" }) }),
      env,
    } as any);
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.broadcast_signout).toBe("true");
  });

  it("returns work-schedule defaults when unset", async () => {
    const body = await get();
    expect(body.target_minutes).toBe("480");
    expect(body.weekend_days).toBe("5,6");
    expect(body.week_start).toBe("0");
  });

  it("round-trips valid work-schedule values", async () => {
    await put({ target_minutes: "540", weekend_days: "6", week_start: "1" });
    const body = await get();
    expect(body.target_minutes).toBe("540");
    expect(body.weekend_days).toBe("6");
    expect(body.week_start).toBe("1");
  });

  it("accepts an empty weekend_days (no weekend)", async () => {
    await put({ weekend_days: "" });
    const body = await get();
    expect(body.weekend_days).toBe("");
  });

  it("accepts boundary target_minutes values", async () => {
    await put({ target_minutes: "1" });
    expect((await get()).target_minutes).toBe("1");
    await put({ target_minutes: "1440" });
    expect((await get()).target_minutes).toBe("1440");
  });

  it("rejects out-of-range target_minutes and keeps the prior value", async () => {
    await put({ target_minutes: "540" });
    for (const bad of ["9999", "0", "abc", "", "12.5"]) {
      await put({ target_minutes: bad });
      expect((await get()).target_minutes).toBe("540");
    }
  });

  it("rejects out-of-range week_start and keeps the prior value", async () => {
    await put({ week_start: "3" });
    for (const bad of ["9", "-1", "abc", ""]) {
      await put({ week_start: bad });
      expect((await get()).week_start).toBe("3");
    }
  });

  it("rejects invalid weekend_days and keeps the prior value", async () => {
    await put({ weekend_days: "5,6" });
    for (const bad of ["5,9", "x", "5,", "1.5", "7"]) {
      await put({ weekend_days: bad });
      expect((await get()).weekend_days).toBe("5,6");
    }
  });
});
