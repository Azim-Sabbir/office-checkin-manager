import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

const DEFAULTS = {
  checkin_template: "signing in at {time}",
  checkout_template: "signing out at {time}",
  broadcast_signout: "false",
  target_minutes: "480",
  weekend_days: "5,6",
  week_start: "0",
};

// An integer string in [min, max] (no leading zeros oddities, no floats, no whitespace).
const isIntInRange = (v: unknown, min: number, max: number): v is string => {
  if (typeof v !== "string" || !/^-?\d+$/.test(v)) return false;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max;
};

// A comma-separated list of integers each in [0,6], OR the empty string ("no weekend").
const isWeekendList = (v: unknown): v is string => {
  if (typeof v !== "string") return false;
  if (v === "") return true;
  return v.split(",").every((part) => isIntInRange(part, 0, 6));
};

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const get = async (key: keyof typeof DEFAULTS) =>
    (await ctx.env.SETTINGS.get(key)) ?? DEFAULTS[key];
  return json({
    checkin_template: await get("checkin_template"),
    checkout_template: await get("checkout_template"),
    broadcast_signout: await get("broadcast_signout"),
    target_minutes: await get("target_minutes"),
    weekend_days: await get("weekend_days"),
    week_start: await get("week_start"),
  });
};

export const onRequestPut: PagesFunction<Env> = async (ctx) => {
  const body = (await ctx.request.json().catch(() => ({}))) as Partial<typeof DEFAULTS>;
  const validTemplate = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (validTemplate(body.checkin_template)) await ctx.env.SETTINGS.put("checkin_template", body.checkin_template!);
  if (validTemplate(body.checkout_template)) await ctx.env.SETTINGS.put("checkout_template", body.checkout_template!);
  if (body.broadcast_signout === "true" || body.broadcast_signout === "false") {
    await ctx.env.SETTINGS.put("broadcast_signout", body.broadcast_signout);
  }
  if (isIntInRange(body.target_minutes, 1, 1440)) {
    await ctx.env.SETTINGS.put("target_minutes", body.target_minutes);
  }
  if (isWeekendList(body.weekend_days)) {
    await ctx.env.SETTINGS.put("weekend_days", body.weekend_days);
  }
  if (isIntInRange(body.week_start, 0, 6)) {
    await ctx.env.SETTINGS.put("week_start", body.week_start);
  }
  return json({ ok: true });
};
