import { deleteSessionById } from "../../lib/db";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

// Removes a single session row by id. DB-only — never touches Slack. Note:
// deleting today's Slack-sourced row can be re-imported by the history sync
// (same as reset-today); past days are safe (sync only reconciles today).
export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const input = (await ctx.request.json().catch(() => ({}))) as { id?: unknown };
  const id = Number(input?.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: "invalid_id" }, 400);

  const deleted = await deleteSessionById(ctx.env.DB, id);
  return json({ ok: true, deleted });
};
