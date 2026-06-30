import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { onRequestGet, onRequestPut } from "../../functions/api/settings";

beforeEach(async () => {
  await env.SETTINGS.delete("checkin_template");
  await env.SETTINGS.delete("checkout_template");
  await env.SETTINGS.delete("broadcast_signout");
});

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
});
