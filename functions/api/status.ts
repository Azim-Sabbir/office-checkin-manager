import { getOpenSession, getSessionsInRange, hasClosedSessionOn } from "../../lib/db";
import { summarize } from "../../lib/stats";
import { workDate, shiftDate } from "../../lib/time";
import { isTestMode } from "../../lib/channel";
import { deriveStatus } from "../../lib/state";
import { syncTodayFromSlack } from "../../lib/slack-sync";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const now = new Date();
  const today = workDate(now);
  const testMode = isTestMode(ctx.env);

  // Sign-ins/outs made directly in Slack are imported before deriving state.
  // If the token can't read history (missing scope) we serve DB-only state.
  let slackSync = true;
  try {
    await syncTodayFromSlack({ db, env: ctx.env, now });
  } catch {
    slackSync = false;
  }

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
    slackSync,
    today,
    now: now.toISOString(),
    last30: summarize(rows),
  });
};
