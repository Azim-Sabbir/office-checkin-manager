import { env } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import stateMachine from "../../migrations/0002_state_machine.sql?raw";

export async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const sql of [schema, stateMachine]) {
    for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
  }
}
