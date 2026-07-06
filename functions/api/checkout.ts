import { getOpenSession, closeSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { workDate, localTime, minutesBetween } from "../../lib/time";
import { json } from "../../lib/http";
import { resolveChannel } from "../../lib/channel";
import { syncTodayFromSlack } from "../../lib/slack-sync";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const now = new Date();
  const today = workDate(now);

  // A sign-out already made directly in Slack closes the session during sync,
  // so this request 409s instead of posting a duplicate sign-out message.
  try {
    await syncTodayFromSlack({ db, env: ctx.env, now });
  } catch {}

  // Only today's open session may be signed out. A stale previous-day open row
  // is not "in" today, so we treat it as not checked in.
  const open = await getOpenSession(db);
  if (!open || open.work_date !== today) return json({ error: "not_checked_in" }, 409);

  const template = (await ctx.env.SETTINGS.get("checkout_template")) ?? "signing out at {time}";
  const time = localTime(now);
  const text = renderTemplate(template, { time });

  const broadcastSetting = (await ctx.env.SETTINGS.get("broadcast_signout")) ?? "false";

  let channel: string;
  try {
    channel = resolveChannel(ctx.env);
  } catch (e) {
    return json({ error: "config_error", detail: (e as Error).message }, 500);
  }

  try {
    await postMessage({
      token: ctx.env.SLACK_USER_TOKEN,
      channel,
      text,
      threadTs: open.slack_ts,
      replyBroadcast: broadcastSetting === "true",
    });
  } catch (e) {
    return json({ error: "slack_failed", detail: (e as Error).message }, 502);
  }

  const session = await closeSession(db, open.id, {
    checkout_at: now.toISOString(),
    checkout_local: time,
    duration_minutes: minutesBetween(new Date(open.checkin_at), now),
  });
  return json({ status: "out", session }, 200);
};
