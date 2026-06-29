import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

const DEFAULTS = {
  checkin_template: "signing in at {time}",
  checkout_template: "signing out at {time}",
};

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const checkin = (await ctx.env.SETTINGS.get("checkin_template")) ?? DEFAULTS.checkin_template;
  const checkout = (await ctx.env.SETTINGS.get("checkout_template")) ?? DEFAULTS.checkout_template;
  return json({ checkin_template: checkin, checkout_template: checkout });
};

export const onRequestPut: PagesFunction<Env> = async (ctx) => {
  const body = (await ctx.request.json().catch(() => ({}))) as Partial<typeof DEFAULTS>;
  const valid = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (valid(body.checkin_template)) await ctx.env.SETTINGS.put("checkin_template", body.checkin_template!);
  if (valid(body.checkout_template)) await ctx.env.SETTINGS.put("checkout_template", body.checkout_template!);
  return json({ ok: true });
};
