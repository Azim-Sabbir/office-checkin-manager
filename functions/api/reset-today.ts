import { deleteSessionsOn } from "../../lib/db";
import { workDate } from "../../lib/time";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

// Testing aid: wipes today's rows from D1 only. Never touches Slack.
export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const deleted = await deleteSessionsOn(ctx.env.DB, workDate(new Date()));
  return json({ ok: true, deleted, status: "out" }, 200);
};
