import { getOpenSession, getSessionsInRange, hasClosedSessionOn } from "../../lib/db";
import { summarize } from "../../lib/stats";
import { workDate, shiftDate } from "../../lib/time";
import { isTestMode } from "../../lib/channel";
import { deriveStatus } from "../../lib/state";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const now = new Date();
  const today = workDate(now);
  const testMode = isTestMode(ctx.env);

  const open = await getOpenSession(db);
  const hasClosedToday = await hasClosedSessionOn(db, today);
  const { state, todayOpen, staleOpen } = deriveStatus({ open, today, hasClosedToday, testMode });

  const from = shiftDate(today, -29);
  const rows = await getSessionsInRange(db, from, today);

  return json({
    status: state,
    open: todayOpen ? open : null,
    staleOpen: staleOpen ? open : null,
    testMode,
    today,
    now: now.toISOString(),
    last30: summarize(rows),
  });
};
