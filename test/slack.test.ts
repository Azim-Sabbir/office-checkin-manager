import { describe, it, expect, vi } from "vitest";
import { postMessage } from "../lib/slack";

function mockFetch(payload: object) {
  return vi.fn<(input: any, init?: any) => Promise<Response>>(
    async () => new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" } })
  );
}

describe("postMessage", () => {
  it("posts text and returns ts", async () => {
    const f = mockFetch({ ok: true, ts: "1718000000.000100" });
    const res = await postMessage({ token: "xoxp-x", channel: "C1", text: "signing in at 09:00 am" }, f as any);
    expect(res.ts).toBe("1718000000.000100");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://slack.com/api/chat.postMessage");
    expect((init as RequestInit).method).toBe("POST");
    const body = (init as any).body as URLSearchParams;
    expect(body.get("channel")).toBe("C1");
    expect(body.get("text")).toBe("signing in at 09:00 am");
    expect(body.get("thread_ts")).toBeNull();
  });

  it("includes thread_ts when replying", async () => {
    const f = mockFetch({ ok: true, ts: "2.0" });
    await postMessage({ token: "t", channel: "C1", text: "signing out at 06:00 pm", threadTs: "1.5" }, f as any);
    const body = (f.mock.calls[0][1] as any).body as URLSearchParams;
    expect(body.get("thread_ts")).toBe("1.5");
  });

  it("sets reply_broadcast=true when threadTs present and replyBroadcast true", async () => {
    const f = mockFetch({ ok: true, ts: "2.0" });
    await postMessage(
      { token: "t", channel: "C1", text: "signing out at 06:00 pm", threadTs: "1.5", replyBroadcast: true },
      f as any
    );
    const body = (f.mock.calls[0][1] as any).body as URLSearchParams;
    expect(body.get("reply_broadcast")).toBe("true");
  });

  it("omits reply_broadcast when not requested", async () => {
    const f = mockFetch({ ok: true, ts: "2.0" });
    await postMessage({ token: "t", channel: "C1", text: "signing out at 06:00 pm", threadTs: "1.5" }, f as any);
    const body = (f.mock.calls[0][1] as any).body as URLSearchParams;
    expect(body.get("reply_broadcast")).toBeNull();
  });

  it("omits reply_broadcast when replyBroadcast true but no threadTs", async () => {
    const f = mockFetch({ ok: true, ts: "2.0" });
    await postMessage({ token: "t", channel: "C1", text: "signing in at 09:00 am", replyBroadcast: true }, f as any);
    const body = (f.mock.calls[0][1] as any).body as URLSearchParams;
    expect(body.get("reply_broadcast")).toBeNull();
  });

  it("throws on Slack error", async () => {
    const f = mockFetch({ ok: false, error: "not_in_channel" });
    await expect(postMessage({ token: "t", channel: "C1", text: "x" }, f as any)).rejects.toThrow("not_in_channel");
  });
});
