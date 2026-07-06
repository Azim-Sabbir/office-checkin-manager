export interface SlackResult {
  ts: string;
}

export interface SlackHistoryMsg {
  ts: string;
  user?: string;
  text?: string;
  subtype?: string;
  thread_ts?: string;
}

async function slackCall<T extends { ok: boolean; error?: string }>(
  method: string,
  token: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch
): Promise<T> {
  const res = await fetchImpl(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
    },
    body: new URLSearchParams(params),
  });
  const data = (await res.json()) as T;
  if (!data.ok) throw new Error(`Slack error: ${data.error ?? "unknown"}`);
  return data;
}

// Who does this token act as? Needed to tell the user's own messages apart
// from other people's in channel history.
export async function authTest(token: string, fetchImpl: typeof fetch = fetch): Promise<{ userId: string }> {
  const data = await slackCall<{ ok: boolean; user_id?: string; error?: string }>(
    "auth.test", token, {}, fetchImpl
  );
  return { userId: data.user_id! };
}

// Top-level channel messages since `oldest` (epoch seconds as a string).
// Requires channels:history (public) / groups:history (private) scope.
export async function fetchHistory(
  opts: { token: string; channel: string; oldest: string },
  fetchImpl: typeof fetch = fetch
): Promise<SlackHistoryMsg[]> {
  const data = await slackCall<{ ok: boolean; messages?: SlackHistoryMsg[]; error?: string }>(
    "conversations.history",
    opts.token,
    { channel: opts.channel, oldest: opts.oldest, inclusive: "true", limit: "200" },
    fetchImpl
  );
  return data.messages ?? [];
}

// All messages in a thread, including the parent as messages[0].
export async function fetchReplies(
  opts: { token: string; channel: string; ts: string },
  fetchImpl: typeof fetch = fetch
): Promise<SlackHistoryMsg[]> {
  const data = await slackCall<{ ok: boolean; messages?: SlackHistoryMsg[]; error?: string }>(
    "conversations.replies",
    opts.token,
    { channel: opts.channel, ts: opts.ts, limit: "200" },
    fetchImpl
  );
  return data.messages ?? [];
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
