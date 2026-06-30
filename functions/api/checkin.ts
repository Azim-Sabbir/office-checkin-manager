import { getOpenSession, createSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { workDate, localTime } from "../../lib/time";
import { json } from "../../lib/http";
import { resolveChannel } from "../../lib/channel";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const open = await getOpenSession(db);
  if (open) return json({ error: "already_checked_in", session: open }, 409);

  const now = new Date();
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

  const session = await createSession(db, {
    work_date: workDate(now),
    checkin_at: now.toISOString(),
    checkin_local: time,
    slack_ts: result.ts,
  });
  return json({ status: "in", session }, 200);
};
