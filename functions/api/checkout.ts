import { getOpenSession, closeSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { localTime, minutesBetween } from "../../lib/time";
import { json } from "../../lib/http";
import { resolveChannel } from "../../lib/channel";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const open = await getOpenSession(db);
  if (!open) return json({ error: "not_checked_in" }, 409);

  const now = new Date();
  const template = (await ctx.env.SETTINGS.get("checkout_template")) ?? "signing out at {time}";
  const time = localTime(now);
  const text = renderTemplate(template, { time });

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
