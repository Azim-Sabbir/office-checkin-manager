import { getOpenSession, createSession, hasClosedSessionOn, abandonSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { workDate, localTime } from "../../lib/time";
import { json } from "../../lib/http";
import { resolveChannel, isTestMode } from "../../lib/channel";
import { canCheckIn } from "../../lib/state";
import { syncTodayFromSlack } from "../../lib/slack-sync";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const now = new Date();
  const today = workDate(now);

  // A sign-in made directly in Slack must block a double sign-in here, so
  // import it first. Best-effort: a read failure never blocks the action.
  try {
    await syncTodayFromSlack({ db, env: ctx.env, now });
  } catch {}

  const open = await getOpenSession(db);
  const hasClosedToday = await hasClosedSessionOn(db, today);
  const testMode = isTestMode(ctx.env);

  const decision = canCheckIn({ open, today, hasClosedToday, testMode });
  if (!decision.allowed) return json({ error: decision.reason }, 409);

  // A stale previous-day open session is marked incomplete before we sign in.
  if (decision.abandonStale && open) await abandonSession(db, open.id);

  const template = (await ctx.env.SETTINGS.get("checkin_template")) ?? "signing in at {time}";
  const time = localTime(now);
  const text = renderTemplate(template, { time });

  let channel: string;
  try {
    channel = resolveChannel(ctx.env);
  } catch (e) {
    return json({ error: "config_error", detail: (e as Error).message }, 500);
  }

  let result;
  try {
    result = await postMessage({
      token: ctx.env.SLACK_USER_TOKEN,
      channel,
      text,
    });
  } catch (e) {
    return json({ error: "slack_failed", detail: (e as Error).message }, 502);
  }

  let session;
  try {
    session = await createSession(db, {
      work_date: today,
      checkin_at: now.toISOString(),
      checkin_local: time,
      slack_ts: result.ts,
    });
  } catch (e) {
    // The one-open partial unique index rejected a concurrent second open.
    if (/UNIQUE/i.test((e as Error).message)) return json({ error: "already_checked_in" }, 409);
    throw e;
  }
  return json({ status: "in", session }, 200);
};
