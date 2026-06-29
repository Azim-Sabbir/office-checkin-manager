import { timingSafeEqual } from "../../lib/auth";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const key = ctx.request.headers.get("X-Access-Key") ?? "";
  if (!ctx.env.ACCESS_KEY || !timingSafeEqual(key, ctx.env.ACCESS_KEY)) {
    return json({ error: "unauthorized" }, 401);
  }
  return ctx.next();
};
