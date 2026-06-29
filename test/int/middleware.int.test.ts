import { describe, it, expect, vi } from "vitest";
import { env } from "cloudflare:test";
import { onRequest } from "../../functions/api/_middleware";

function ctx(headerKey: string | null) {
  const headers = new Headers();
  if (headerKey !== null) headers.set("X-Access-Key", headerKey);
  return {
    request: new Request("https://x/api/status", { headers }),
    env,
    next: vi.fn(async () => new Response("ok")),
  } as any;
}

describe("auth middleware", () => {
  it("rejects missing key with 401", async () => {
    const res = await onRequest(ctx(null));
    expect(res.status).toBe(401);
  });
  it("rejects wrong key with 401", async () => {
    const res = await onRequest(ctx("nope"));
    expect(res.status).toBe(401);
  });
  it("passes correct key through to next()", async () => {
    const c = ctx("test-access-key"); // matches ACCESS_KEY binding in vitest.workers.config
    const res = await onRequest(c);
    expect(res.status).toBe(200);
    expect(c.next).toHaveBeenCalled();
  });
});
