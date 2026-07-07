// Detect sign-in/out messages the user posted directly in Slack (outside the
// app) and import them into the DB, so the state machine treats them exactly
// like app-made entries. Matching is template-based: a message counts only if
// its full text matches the configured checkin/checkout template.

import { authTest, fetchHistory, fetchReplies } from "./slack";
import { resolveChannel } from "./channel";
import { workDate, dhakaToUtc, localTime, minutesBetween } from "./time";
import {
  getSessionsInRange,
  createSession,
  insertCompletedSession,
  closeSession,
  type Session,
} from "./db";
import type { Env } from "./env";

export interface SlackMsg {
  ts: string;
  user?: string;
  text?: string;
  subtype?: string;
}

// Build a regex that matches any text rendered from the template: literal
// parts are escaped, each {placeholder} becomes a wildcard. Anchored so only
// whole messages count, tolerant of case and surrounding whitespace.
export function templateToRegex(template: string): RegExp {
  const pattern = template
    .split(/\{\w+\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".+");
  return new RegExp(`^\\s*${pattern}\\s*$`, "i");
}

// A sign-out reply posted with "Also send to channel" (broadcast_signout on)
// is a genuine user message, but Slack tags it subtype:"thread_broadcast" in
// BOTH history and replies. Accept that one subtype; every other subtype
// (channel_join, bot_message, tombstones, …) is noise we skip.
const isUserText = (m: SlackMsg) => !m.subtype || m.subtype === "thread_broadcast";

// The user's own real messages matching `re`, excluding ts values the DB
// already knows (the app's own posts appear in history too), oldest first.
export function ownMatches(
  messages: SlackMsg[],
  opts: { userId: string; knownTs: Set<string>; re: RegExp }
): SlackMsg[] {
  return messages
    .filter(
      (m) =>
        m.user === opts.userId &&
        isUserText(m) &&
        !!m.text &&
        !!m.ts &&
        !opts.knownTs.has(m.ts) &&
        opts.re.test(m.text)
    )
    .sort((a, b) => parseFloat(a.ts) - parseFloat(b.ts));
}

const tsToDate = (ts: string) => new Date(parseFloat(ts) * 1000);

// Bring today's DB state in line with what actually happened in the channel.
// Read-only towards Slack — it NEVER posts. Throws on any Slack/config error;
// callers catch and fall back to DB-only state (e.g. token lacks read scope).
export async function syncTodayFromSlack(opts: {
  db: D1Database;
  env: Env;
  now: Date;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const { db, env, now } = opts;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = env.SLACK_USER_TOKEN;
  const channel = resolveChannel(env);
  const today = workDate(now);

  let userId = await env.SETTINGS.get("slack_user_id");
  if (!userId) {
    userId = (await authTest(token, fetchImpl)).userId;
    await env.SETTINGS.put("slack_user_id", userId);
  }

  const checkinRe = templateToRegex((await env.SETTINGS.get("checkin_template")) ?? "signing in at {time}");
  const checkoutRe = templateToRegex((await env.SETTINGS.get("checkout_template")) ?? "signing out at {time}");

  const rows = await getSessionsInRange(db, today, today);
  const knownTs = new Set(rows.map((r) => r.slack_ts).filter(Boolean));
  const oldest = (dhakaToUtc(today, "00:00").getTime() / 1000).toFixed(6);
  const history = await fetchHistory({ token, channel, oldest }, fetchImpl);

  const open = rows.find((r) => r.status === "open") ?? null;
  if (open) {
    await closeIfSignedOutInSlack({ db, open, token, channel, userId, knownTs, checkoutRe, history, fetchImpl });
    return;
  }

  // No open session: import an external sign-in (and its sign-out) if one
  // exists. Closed sessions earlier the same day don't matter — dedup by
  // knownTs already keeps their messages from being re-imported.
  const cin = ownMatches(history, { userId, knownTs, re: checkinRe })[0];
  if (!cin) return;

  const replies = (await fetchReplies({ token, channel, ts: cin.ts }, fetchImpl)).filter((r) => r.ts !== cin.ts);
  const cout = ownMatches(replies.concat(history), { userId, knownTs, re: checkoutRe }).filter(
    (m) => parseFloat(m.ts) > parseFloat(cin.ts)
  )[0];

  const inAt = tsToDate(cin.ts);
  try {
    if (cout) {
      const outAt = tsToDate(cout.ts);
      await insertCompletedSession(db, {
        work_date: today,
        checkin_at: inAt.toISOString(),
        checkin_local: localTime(inAt),
        slack_ts: cin.ts,
        checkout_at: outAt.toISOString(),
        checkout_local: localTime(outAt),
        duration_minutes: minutesBetween(inAt, outAt),
        source: "slack",
      });
    } else {
      await createSession(db, {
        work_date: today,
        checkin_at: inAt.toISOString(),
        checkin_local: localTime(inAt),
        slack_ts: cin.ts,
        source: "slack",
      });
    }
  } catch (e) {
    // A concurrent request imported the same messages first — that's fine.
    if (!/UNIQUE/i.test((e as Error).message)) throw e;
  }
}

// An open session + a hand-typed sign-out (threaded reply on the sign-in
// message, or a standalone later channel message) → close the session.
async function closeIfSignedOutInSlack(opts: {
  db: D1Database;
  open: Session;
  token: string;
  channel: string;
  userId: string;
  knownTs: Set<string>;
  checkoutRe: RegExp;
  history: SlackMsg[];
  fetchImpl: typeof fetch;
}): Promise<void> {
  const { db, open } = opts;
  let candidates: SlackMsg[] = opts.history;
  if (open.slack_ts) {
    const replies = await fetchReplies(
      { token: opts.token, channel: opts.channel, ts: open.slack_ts },
      opts.fetchImpl
    );
    candidates = replies.filter((r) => r.ts !== open.slack_ts).concat(candidates);
  }
  const checkinMs = new Date(open.checkin_at).getTime();
  const cout = ownMatches(candidates, { userId: opts.userId, knownTs: opts.knownTs, re: opts.checkoutRe }).filter(
    (m) => tsToDate(m.ts).getTime() > checkinMs
  )[0];
  if (!cout) return;

  const outAt = tsToDate(cout.ts);
  await closeSession(db, open.id, {
    checkout_at: outAt.toISOString(),
    checkout_local: localTime(outAt),
    duration_minutes: minutesBetween(new Date(open.checkin_at), outAt),
  });
}
