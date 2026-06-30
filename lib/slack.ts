export interface SlackResult {
  ts: string;
}

export async function postMessage(
  opts: { token: string; channel: string; text: string; threadTs?: string; replyBroadcast?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<SlackResult> {
  const body = new URLSearchParams();
  body.set("channel", opts.channel);
  body.set("text", opts.text);
  if (opts.threadTs) body.set("thread_ts", opts.threadTs);
  if (opts.replyBroadcast && opts.threadTs) body.set("reply_broadcast", "true");

  const res = await fetchImpl("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.token}`,
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
    },
    body,
  });
  const data = (await res.json()) as { ok: boolean; ts?: string; error?: string };
  if (!data.ok) throw new Error(`Slack error: ${data.error ?? "unknown"}`);
  return { ts: data.ts! };
}
