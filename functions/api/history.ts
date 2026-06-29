import { getSessionsInRange } from "../../lib/db";
import { summarize } from "../../lib/stats";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const url = new URL(ctx.request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!from || !to || !DATE.test(from) || !DATE.test(to)) {
    return json({ error: "invalid_range" }, 400);
  }
  if (from > to) {
    return json({ error: "invalid_range" }, 400);
  }
  const sessions = await getSessionsInRange(ctx.env.DB, from, to);
  return json({ from, to, sessions, summary: summarize(sessions) });
};
