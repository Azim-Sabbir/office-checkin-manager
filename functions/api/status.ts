import { getOpenSession, getSessionsInRange } from "../../lib/db";
import { summarize } from "../../lib/stats";
import { workDate, shiftDate } from "../../lib/time";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const now = new Date();
  const open = await getOpenSession(ctx.env.DB);
  const today = workDate(now);
  const from = shiftDate(today, -29);
  const rows = await getSessionsInRange(ctx.env.DB, from, today);
  return json({
    status: open ? "in" : "out",
    open,
    now: now.toISOString(),
    last30: summarize(rows),
  });
};
