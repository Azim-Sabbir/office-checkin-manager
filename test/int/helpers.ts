import { env } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";

export async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
