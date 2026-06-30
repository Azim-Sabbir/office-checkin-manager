import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

const DEFAULTS = {
  checkin_template: "signing in at {time}",
  checkout_template: "signing out at {time}",
  broadcast_signout: "false",
};

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const checkin = (await ctx.env.SETTINGS.get("checkin_template")) ?? DEFAULTS.checkin_template;
  const checkout = (await ctx.env.SETTINGS.get("checkout_template")) ?? DEFAULTS.checkout_template;
  const broadcast = (await ctx.env.SETTINGS.get("broadcast_signout")) ?? DEFAULTS.broadcast_signout;
  return json({ checkin_template: checkin, checkout_template: checkout, broadcast_signout: broadcast });
};

export const onRequestPut: PagesFunction<Env> = async (ctx) => {
  const body = (await ctx.request.json().catch(() => ({}))) as Partial<typeof DEFAULTS>;
  const validTemplate = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (validTemplate(body.checkin_template)) await ctx.env.SETTINGS.put("checkin_template", body.checkin_template!);
  if (validTemplate(body.checkout_template)) await ctx.env.SETTINGS.put("checkout_template", body.checkout_template!);
  if (body.broadcast_signout === "true" || body.broadcast_signout === "false") {
    await ctx.env.SETTINGS.put("broadcast_signout", body.broadcast_signout);
  }
  return json({ ok: true });
};
