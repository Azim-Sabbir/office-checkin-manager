import {
  getOpenSessionOn,
  createSession,
  closeSession,
  insertCompletedSession,
  deleteSessionsOn,
} from "../../lib/db";
import { workDate, dhakaToUtc, formatHM12, minutesBetween } from "../../lib/time";
import { validateManual } from "../../lib/manual";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

// Manual entries are DB-only by design: they backfill/adjust the app's own
// records and must NEVER post to Slack. Any `sendSlack` field a caller sends
// is ignored — real attendance messages only come from the live sign-in/out
// buttons.
export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;

  const input = (await ctx.request.json()) as {
    mode: string;
    date: string;
    checkinTime?: string;
    checkoutTime?: string;
  };
  const { date, checkinTime, checkoutTime } = input;
  const today = workDate(new Date());

  const v = validateManual({ mode: input.mode, date, checkinTime, checkoutTime, today });
  if (!v.ok) return json({ error: v.error }, 400);
  const mode = v.mode;

  if (mode === "checkin") {
    if (await getOpenSessionOn(db, date)) return json({ error: "already_checked_in" }, 409);

    const checkin_at = dhakaToUtc(date, checkinTime!);
    const session = await createSession(db, {
      work_date: date,
      checkin_at: checkin_at.toISOString(),
      checkin_local: formatHM12(checkinTime!),
      slack_ts: "",
      source: "manual",
    });
    return json({ ok: true, session }, 200);
  }

  if (mode === "checkout") {
    const open = await getOpenSessionOn(db, date);
    if (!open) return json({ error: "not_checked_in" }, 409);

    const checkout_at = dhakaToUtc(date, checkoutTime!);
    if (checkout_at <= new Date(open.checkin_at)) return json({ error: "invalid_range" }, 400);

    const session = await closeSession(db, open.id, {
      checkout_at: checkout_at.toISOString(),
      checkout_local: formatHM12(checkoutTime!),
      duration_minutes: minutesBetween(new Date(open.checkin_at), checkout_at),
    });
    return json({ ok: true, session }, 200);
  }

  // mode === "fullday": replace the date's rows with one completed session.
  const checkin_at = dhakaToUtc(date, checkinTime!);
  const checkout_at = dhakaToUtc(date, checkoutTime!);

  await deleteSessionsOn(db, date);
  const session = await insertCompletedSession(db, {
    work_date: date,
    checkin_at: checkin_at.toISOString(),
    checkin_local: formatHM12(checkinTime!),
    slack_ts: "",
    checkout_at: checkout_at.toISOString(),
    checkout_local: formatHM12(checkoutTime!),
    duration_minutes: minutesBetween(checkin_at, checkout_at),
    source: "manual",
  });
  return json({ ok: true, session }, 200);
};
