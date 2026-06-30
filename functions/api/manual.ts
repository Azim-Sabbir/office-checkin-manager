import {
  getOpenSessionOn,
  createSession,
  closeSession,
  insertCompletedSession,
  deleteSessionsOn,
} from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { workDate, dhakaToUtc, formatHM12, minutesBetween } from "../../lib/time";
import { validateManual } from "../../lib/manual";
import { json } from "../../lib/http";
import { resolveChannel } from "../../lib/channel";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;

  const input = (await ctx.request.json()) as {
    mode: string;
    date: string;
    checkinTime?: string;
    checkoutTime?: string;
    sendSlack?: boolean;
  };
  const { date, checkinTime, checkoutTime, sendSlack } = input;
  const today = workDate(new Date());

  const v = validateManual({ mode: input.mode, date, checkinTime, checkoutTime, today });
  if (!v.ok) return json({ error: v.error }, 400);
  const mode = v.mode;

  // Resolve the Slack channel up front so a misconfiguration is a 500 even when
  // a post is requested (test mode → test channel).
  let channel: string;
  try {
    channel = resolveChannel(ctx.env);
  } catch (e) {
    return json({ error: "config_error", detail: (e as Error).message }, 500);
  }

  // post() wraps a Slack call; a throw is surfaced to the caller so it can
  // return the 502 early (it cannot return from within this helper).
  async function post(text: string, threadTs?: string) {
    return postMessage({ token: ctx.env.SLACK_USER_TOKEN, channel, text, threadTs });
  }

  if (mode === "checkin") {
    if (await getOpenSessionOn(db, date)) return json({ error: "already_checked_in" }, 409);

    const checkin_at = dhakaToUtc(date, checkinTime!);
    const checkin_local = formatHM12(checkinTime!);

    let ts = "";
    if (sendSlack) {
      const tpl = (await ctx.env.SETTINGS.get("checkin_template")) ?? "signing in at {time}";
      try {
        ts = (await post(renderTemplate(tpl, { time: checkin_local }))).ts;
      } catch (e) {
        return json({ error: "slack_failed", detail: (e as Error).message }, 502);
      }
    }

    const session = await createSession(db, {
      work_date: date,
      checkin_at: checkin_at.toISOString(),
      checkin_local,
      slack_ts: ts,
      source: "manual",
    });
    return json({ ok: true, session }, 200);
  }

  if (mode === "checkout") {
    const open = await getOpenSessionOn(db, date);
    if (!open) return json({ error: "not_checked_in" }, 409);

    const checkout_at = dhakaToUtc(date, checkoutTime!);
    if (checkout_at <= new Date(open.checkin_at)) return json({ error: "invalid_range" }, 400);

    const checkout_local = formatHM12(checkoutTime!);
    const duration_minutes = minutesBetween(new Date(open.checkin_at), checkout_at);

    if (sendSlack) {
      const tpl = (await ctx.env.SETTINGS.get("checkout_template")) ?? "signing out at {time}";
      try {
        await post(renderTemplate(tpl, { time: checkout_local }), open.slack_ts || undefined);
      } catch (e) {
        return json({ error: "slack_failed", detail: (e as Error).message }, 502);
      }
    }

    const session = await closeSession(db, open.id, {
      checkout_at: checkout_at.toISOString(),
      checkout_local,
      duration_minutes,
    });
    return json({ ok: true, session }, 200);
  }

  // mode === "fullday"
  const checkin_at = dhakaToUtc(date, checkinTime!);
  const checkout_at = dhakaToUtc(date, checkoutTime!);
  const checkin_local = formatHM12(checkinTime!);
  const checkout_local = formatHM12(checkoutTime!);
  const duration_minutes = minutesBetween(checkin_at, checkout_at);

  // Post to Slack BEFORE touching the DB so a failed post never destroys the
  // date's existing history (the "Replace" delete must only run on success).
  let ts = "";
  if (sendSlack) {
    const inTpl = (await ctx.env.SETTINGS.get("checkin_template")) ?? "signing in at {time}";
    const outTpl = (await ctx.env.SETTINGS.get("checkout_template")) ?? "signing out at {time}";
    try {
      // Residual non-atomicity: if the sign-in post succeeds but the threaded
      // sign-out post throws, an orphan sign-in message may remain in Slack with
      // no DB row. That is an inherent limitation of two separate Slack calls and
      // is accepted here — we do not attempt to roll back the first message.
      ts = (await post(renderTemplate(inTpl, { time: checkin_local }))).ts;
      await post(renderTemplate(outTpl, { time: checkout_local }), ts);
    } catch (e) {
      return json({ error: "slack_failed", detail: (e as Error).message }, 502);
    }
  }

  // Only now that the post(s) succeeded (or were skipped): clear any existing
  // rows for that date, then insert the new completed session.
  await deleteSessionsOn(db, date);

  const session = await insertCompletedSession(db, {
    work_date: date,
    checkin_at: checkin_at.toISOString(),
    checkin_local,
    slack_ts: ts,
    checkout_at: checkout_at.toISOString(),
    checkout_local,
    duration_minutes,
    source: "manual",
  });
  return json({ ok: true, session }, 200);
};
