# Office Check-in Manager — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a personal PWA (installed to an iPhone home screen) that one-tap checks in/out of Slack `#wpdev-checkin` *as the user* and stores durable check-in history with daily/monthly stats.

**Architecture:** A single Cloudflare Pages project serves a static vanilla-JS PWA and `/api/*` Pages Functions on the same origin. Functions hold the Slack user token + channel id as secrets, post to Slack via `chat.postMessage` (threading the sign-out reply via the saved message `ts`), and persist sessions in D1 (SQLite). KV stores editable message-wording templates. A passcode guards every `/api/*` call.

**Tech Stack:** Cloudflare Pages + Pages Functions (TypeScript), D1, KV, Wrangler CLI; vanilla HTML/CSS/JS frontend; Vitest for tests (`@cloudflare/vitest-pool-workers` for binding-backed handler tests); `sharp` to generate PNG icons.

**Design doc:** `docs/plans/2026-06-29-office-checkin-manager-design.md`

**Conventions for the executor:**
- Bangladesh time = `UTC + 6h`, no DST.
- DRY (shared helpers in `lib/`), YAGNI (no v2 features), TDD where logic is non-trivial, commit after every passing task.
- Secrets NEVER committed — already protected by `.gitignore`.
- Real Slack credentials live in `creadentials.json` (gitignored): `userOauthToken` = `xoxp-…` and `checkinTestChanlleId` (the private test channel). These go into Cloudflare secrets / `.dev.vars`, never into source. NOTE: a fail-safe `TEST_MODE` (default ON) forces all posts to the test channel; the real channel id is intentionally not stored while testing.

---

## Phase 0 — Scaffolding & tooling

### Task 1: Initialize project, deps, configs, and a smoke test

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `vitest.workers.config.ts`, `wrangler.toml`, `.dev.vars.example`, `test/smoke.test.ts`, `test/int/smoke.int.test.ts`

**Step 1: Create `package.json`**

```json
{
  "name": "office-checkin-manager",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler pages dev public",
    "test:unit": "vitest run --config vitest.config.ts",
    "test:int": "vitest run --config vitest.workers.config.ts",
    "test": "npm run test:unit && npm run test:int",
    "icons": "node scripts/gen-icons.mjs",
    "deploy": "wrangler pages deploy public --project-name office-checkin-manager",
    "db:local": "wrangler d1 migrations apply checkin-db --local",
    "db:remote": "wrangler d1 migrations apply checkin-db --remote"
  },
  "devDependencies": {
    "@cloudflare/vitest-pool-workers": "^0.5.0",
    "@cloudflare/workers-types": "^4.20250101.0",
    "sharp": "^0.33.0",
    "typescript": "^5.6.0",
    "vitest": "~2.1.0",
    "wrangler": "^3.90.0"
  }
}
```

**Step 2: Install**

Run: `npm install`
Expected: completes, creates `node_modules/` and `package-lock.json`.

**Step 3: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true
  },
  "include": ["lib", "functions", "test"]
}
```

**Step 4: Create `vitest.config.ts`** (Node env, pure-logic unit tests)

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    exclude: ["test/int/**"],
  },
});
```

**Step 5: Create `vitest.workers.config.ts`** (Workers runtime, binding-backed handler tests)

```ts
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    include: ["test/int/**/*.int.test.ts"],
    poolOptions: {
      workers: {
        miniflare: {
          compatibilityDate: "2025-01-01",
          compatibilityFlags: ["nodejs_compat"],
          d1Databases: ["DB"],
          kvNamespaces: ["SETTINGS"],
          bindings: {
            SLACK_USER_TOKEN: "xoxp-test-token",
            SLACK_CHANNEL_ID: "C_TEST",
            ACCESS_KEY: "test-access-key",
          },
        },
      },
    },
  },
});
```

**Step 6: Create `wrangler.toml`** (real ids filled in Task 17)

```toml
name = "office-checkin-manager"
pages_build_output_dir = "public"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]

[[d1_databases]]
binding = "DB"
database_name = "checkin-db"
database_id = "REPLACE_AFTER_D1_CREATE"

[[kv_namespaces]]
binding = "SETTINGS"
id = "REPLACE_AFTER_KV_CREATE"
```

**Step 7: Create `.dev.vars.example`** (copy to `.dev.vars` locally; `.dev.vars` is gitignored)

```
SLACK_USER_TOKEN=xoxp-...
TEST_MODE=true
SLACK_TEST_CHANNEL_ID=C...private-test-channel
SLACK_CHANNEL_ID=
ACCESS_KEY=generate-with-openssl-rand-hex-32
```

**Step 8: Create `test/smoke.test.ts`**

```ts
import { describe, it, expect } from "vitest";

describe("smoke (node)", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });
});
```

**Step 9: Create `test/int/smoke.int.test.ts`** (verifies bindings exist in the worker pool)

```ts
import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";

describe("smoke (workers pool)", () => {
  it("has D1 and KV bindings", () => {
    expect(env.DB).toBeDefined();
    expect(env.SETTINGS).toBeDefined();
    expect(env.ACCESS_KEY).toBe("test-access-key");
  });
});
```

**Step 10: Run both test suites**

Run: `npm test`
Expected: both `test:unit` and `test:int` PASS. If the workers pool errors, fix config before proceeding — everything later depends on it.

**Step 11: Commit**

```bash
git add -A
git commit -m "chore: scaffold project, tooling, and test harness"
```

---

## Phase 1 — Pure logic (strict TDD, Node)

Shared types/helpers live in `lib/`. Each task: write failing test → run (fail) → implement → run (pass) → commit.

### Task 2: Time helpers (`lib/time.ts`)

**Files:** Create `lib/time.ts`, `test/time.test.ts`

**Step 1: Failing test** — `test/time.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { dhakaParts, workDate, formatTime12, localTime, minutesBetween, shiftDate } from "../lib/time";

describe("time helpers (Dhaka = UTC+6)", () => {
  it("converts a UTC instant to Dhaka date/time parts", () => {
    const p = dhakaParts(new Date("2026-06-29T03:00:00Z")); // +6 => 09:00
    expect(p).toEqual({ date: "2026-06-29", hour: 9, minute: 0 });
  });

  it("rolls into the next Dhaka day after 18:00 UTC", () => {
    expect(workDate(new Date("2026-06-29T20:00:00Z"))).toBe("2026-06-30"); // 02:00 next day
  });

  it("formats 12-hour clock with am/pm", () => {
    expect(formatTime12(9, 0)).toBe("09:00 am");
    expect(formatTime12(18, 10)).toBe("06:10 pm");
    expect(formatTime12(0, 0)).toBe("12:00 am");
    expect(formatTime12(12, 5)).toBe("12:05 pm");
  });

  it("localTime composes parts + format", () => {
    expect(localTime(new Date("2026-06-29T12:30:00Z"))).toBe("06:30 pm");
  });

  it("minutesBetween rounds and floors at zero", () => {
    const a = new Date("2026-06-29T03:00:00Z");
    const b = new Date("2026-06-29T11:30:00Z");
    expect(minutesBetween(a, b)).toBe(510);
    expect(minutesBetween(b, a)).toBe(0);
  });

  it("shiftDate moves a YYYY-MM-DD string by N days", () => {
    expect(shiftDate("2026-06-29", -29)).toBe("2026-05-31");
    expect(shiftDate("2026-06-29", 1)).toBe("2026-06-30");
  });
});
```

**Step 2: Run → expect FAIL** — `npx vitest run --config vitest.config.ts test/time.test.ts`

**Step 3: Implement `lib/time.ts`**

```ts
const DHAKA_OFFSET_MIN = 6 * 60; // UTC+6, no DST

export function dhakaParts(date: Date): { date: string; hour: number; minute: number } {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MIN * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes() };
}

export function workDate(date: Date): string {
  return dhakaParts(date).date;
}

export function formatTime12(hour: number, minute: number): string {
  const ampm = hour < 12 ? "am" : "pm";
  let h = hour % 12;
  if (h === 0) h = 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`;
}

export function localTime(date: Date): string {
  const p = dhakaParts(date);
  return formatTime12(p.hour, p.minute);
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) + deltaDays * 86_400_000);
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
```

**Step 4: Run → expect PASS**

**Step 5: Commit** — `git add -A && git commit -m "feat: Dhaka time helpers"`

---

### Task 3: Message templates (`lib/templates.ts`)

**Files:** Create `lib/templates.ts`, `test/templates.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect } from "vitest";
import { renderTemplate } from "../lib/templates";

describe("renderTemplate", () => {
  it("substitutes {time}", () => {
    expect(renderTemplate("signing in at {time}", { time: "09:00 am" })).toBe("signing in at 09:00 am");
  });
  it("leaves unknown placeholders intact", () => {
    expect(renderTemplate("hi {name}", { time: "x" })).toBe("hi {name}");
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `lib/templates.ts`**

```ts
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => (key in vars ? vars[key] : `{${key}}`));
}
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: message template rendering"`

---

### Task 4: Stats (`lib/stats.ts`)

**Files:** Create `lib/stats.ts`, `test/stats.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect } from "vitest";
import { summarize, formatDuration } from "../lib/stats";

describe("summarize (avg over worked days)", () => {
  it("counts distinct worked days, sums minutes, averages over days", () => {
    const rows = [
      { work_date: "2026-06-29", duration_minutes: 480 },
      { work_date: "2026-06-29", duration_minutes: 60 }, // 2 sessions same day => 1 day, 540 min
      { work_date: "2026-06-28", duration_minutes: 420 },
    ];
    expect(summarize(rows)).toEqual({ days: 2, totalMinutes: 960, avgMinutes: 480 });
  });
  it("ignores open (null-duration) sessions", () => {
    const rows = [
      { work_date: "2026-06-29", duration_minutes: null },
      { work_date: "2026-06-28", duration_minutes: 300 },
    ];
    expect(summarize(rows)).toEqual({ days: 1, totalMinutes: 300, avgMinutes: 300 });
  });
  it("handles empty", () => {
    expect(summarize([])).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 });
  });
});

describe("formatDuration", () => {
  it("formats hours and zero-padded minutes", () => {
    expect(formatDuration(492)).toBe("8h 12m");
    expect(formatDuration(60)).toBe("1h 00m");
    expect(formatDuration(5)).toBe("0h 05m");
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `lib/stats.ts`**

```ts
export interface SessionRow {
  work_date: string;
  duration_minutes: number | null;
}

export function summarize(sessions: SessionRow[]): { days: number; totalMinutes: number; avgMinutes: number } {
  const closed = sessions.filter((s) => s.duration_minutes != null);
  const days = new Set(closed.map((s) => s.work_date)).size;
  const totalMinutes = closed.reduce((sum, s) => sum + (s.duration_minutes ?? 0), 0);
  const avgMinutes = days === 0 ? 0 : Math.round(totalMinutes / days);
  return { days, totalMinutes, avgMinutes };
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: stats summarize + duration formatting"`

---

### Task 5: Constant-time auth compare (`lib/auth.ts`)

**Files:** Create `lib/auth.ts`, `test/auth.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect } from "vitest";
import { timingSafeEqual } from "../lib/auth";

describe("timingSafeEqual", () => {
  it("true for equal strings", () => expect(timingSafeEqual("abc123", "abc123")).toBe(true));
  it("false for different strings", () => expect(timingSafeEqual("abc123", "abc124")).toBe(false));
  it("false for different lengths", () => expect(timingSafeEqual("abc", "abcd")).toBe(false));
  it("false when one is empty", () => expect(timingSafeEqual("", "abc")).toBe(false));
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `lib/auth.ts`**

```ts
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) {
    let dummy = 1;
    for (let i = 0; i < ab.length; i++) dummy |= ab[i] ^ (bb[i % (bb.length || 1)] ?? 0);
    return false;
  }
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: constant-time string compare"`

---

### Task 6: Slack client (`lib/slack.ts`)

**Files:** Create `lib/slack.ts`, `test/slack.test.ts`

**Step 1: Failing test** (injected fetch — pure, no network)

```ts
import { describe, it, expect, vi } from "vitest";
import { postMessage } from "../lib/slack";

function mockFetch(payload: object) {
  return vi.fn(async () => new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" } }));
}

describe("postMessage", () => {
  it("posts text and returns ts", async () => {
    const f = mockFetch({ ok: true, ts: "1718000000.000100" });
    const res = await postMessage({ token: "xoxp-x", channel: "C1", text: "signing in at 09:00 am" }, f as any);
    expect(res.ts).toBe("1718000000.000100");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://slack.com/api/chat.postMessage");
    expect((init as RequestInit).method).toBe("POST");
    const body = (init as any).body as URLSearchParams;
    expect(body.get("channel")).toBe("C1");
    expect(body.get("text")).toBe("signing in at 09:00 am");
    expect(body.get("thread_ts")).toBeNull();
  });

  it("includes thread_ts when replying", async () => {
    const f = mockFetch({ ok: true, ts: "2.0" });
    await postMessage({ token: "t", channel: "C1", text: "signing out at 06:00 pm", threadTs: "1.5" }, f as any);
    const body = (f.mock.calls[0][1] as any).body as URLSearchParams;
    expect(body.get("thread_ts")).toBe("1.5");
  });

  it("throws on Slack error", async () => {
    const f = mockFetch({ ok: false, error: "not_in_channel" });
    await expect(postMessage({ token: "t", channel: "C1", text: "x" }, f as any)).rejects.toThrow("not_in_channel");
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `lib/slack.ts`**

```ts
export interface SlackResult {
  ts: string;
}

export async function postMessage(
  opts: { token: string; channel: string; text: string; threadTs?: string },
  fetchImpl: typeof fetch = fetch
): Promise<SlackResult> {
  const body = new URLSearchParams();
  body.set("channel", opts.channel);
  body.set("text", opts.text);
  if (opts.threadTs) body.set("thread_ts", opts.threadTs);

  const res = await fetchImpl("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.token}`,
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
    },
    body,
  });
  const data = (await res.json()) as { ok: boolean; ts?: string; error?: string };
  if (!data.ok) throw new Error(`Slack error: ${data.error ?? "unknown"}`);
  return { ts: data.ts! };
}
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: Slack chat.postMessage client"`

---

## Phase 2 — Data layer, shared backend helpers, and handlers

### Task 7: Schema migration + DB helpers

**Files:** Create `migrations/0001_init.sql`, `lib/env.ts`, `lib/http.ts`, `lib/db.ts`, `test/int/db.int.test.ts`

**Step 1: Create `migrations/0001_init.sql`**

```sql
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_date TEXT NOT NULL,
  checkin_at TEXT NOT NULL,
  checkin_local TEXT NOT NULL,
  slack_ts TEXT NOT NULL,
  checkout_at TEXT,
  checkout_local TEXT,
  duration_minutes INTEGER,
  status TEXT NOT NULL DEFAULT 'open'
);
CREATE INDEX IF NOT EXISTS idx_sessions_work_date ON sessions(work_date);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
```

**Step 2: Create `lib/env.ts`**

```ts
export interface Env {
  DB: D1Database;
  SETTINGS: KVNamespace;
  SLACK_USER_TOKEN: string;
  SLACK_CHANNEL_ID: string;
  ACCESS_KEY: string;
}
```

**Step 3: Create `lib/http.ts`**

```ts
export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
```

**Step 4: Create `lib/db.ts`**

```ts
export interface Session {
  id: number;
  work_date: string;
  checkin_at: string;
  checkin_local: string;
  slack_ts: string;
  checkout_at: string | null;
  checkout_local: string | null;
  duration_minutes: number | null;
  status: "open" | "closed";
}

export async function getOpenSession(db: D1Database): Promise<Session | null> {
  return await db
    .prepare(`SELECT * FROM sessions WHERE status='open' ORDER BY id DESC LIMIT 1`)
    .first<Session>();
}

export async function createSession(
  db: D1Database,
  s: { work_date: string; checkin_at: string; checkin_local: string; slack_ts: string }
): Promise<Session> {
  const row = await db
    .prepare(
      `INSERT INTO sessions (work_date, checkin_at, checkin_local, slack_ts, status)
       VALUES (?, ?, ?, ?, 'open') RETURNING *`
    )
    .bind(s.work_date, s.checkin_at, s.checkin_local, s.slack_ts)
    .first<Session>();
  return row!;
}

export async function closeSession(
  db: D1Database,
  id: number,
  c: { checkout_at: string; checkout_local: string; duration_minutes: number }
): Promise<Session> {
  const row = await db
    .prepare(
      `UPDATE sessions SET checkout_at=?, checkout_local=?, duration_minutes=?, status='closed'
       WHERE id=? RETURNING *`
    )
    .bind(c.checkout_at, c.checkout_local, c.duration_minutes, id)
    .first<Session>();
  return row!;
}

export async function getSessionsInRange(db: D1Database, from: string, to: string): Promise<Session[]> {
  const res = await db
    .prepare(`SELECT * FROM sessions WHERE work_date >= ? AND work_date <= ? ORDER BY work_date DESC, id DESC`)
    .bind(from, to)
    .all<Session>();
  return res.results ?? [];
}
```

**Step 5: Create test helper inline + failing test** — `test/int/db.int.test.ts`

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
// Vite raw import keeps the test schema in sync with the real migration.
import schema from "../../migrations/0001_init.sql?raw";
import { getOpenSession, createSession, closeSession, getSessionsInRange } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) {
    await env.DB.prepare(stmt).run();
  }
}

beforeEach(resetDb);

describe("db helpers", () => {
  it("creates an open session and finds it", async () => {
    const created = await createSession(env.DB, {
      work_date: "2026-06-29",
      checkin_at: "2026-06-29T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1.1",
    });
    expect(created.status).toBe("open");
    const open = await getOpenSession(env.DB);
    expect(open?.id).toBe(created.id);
  });

  it("closes a session with duration", async () => {
    const s = await createSession(env.DB, {
      work_date: "2026-06-29",
      checkin_at: "2026-06-29T03:00:00.000Z",
      checkin_local: "09:00 am",
      slack_ts: "1.1",
    });
    const closed = await closeSession(env.DB, s.id, {
      checkout_at: "2026-06-29T11:00:00.000Z",
      checkout_local: "05:00 pm",
      duration_minutes: 480,
    });
    expect(closed.status).toBe("closed");
    expect(closed.duration_minutes).toBe(480);
    expect(await getOpenSession(env.DB)).toBeNull();
  });

  it("queries a date range inclusive", async () => {
    for (const d of ["2026-06-27", "2026-06-28", "2026-06-29"]) {
      const s = await createSession(env.DB, { work_date: d, checkin_at: d + "T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
      await closeSession(env.DB, s.id, { checkout_at: d + "T11:00:00Z", checkout_local: "05:00 pm", duration_minutes: 480 });
    }
    const rows = await getSessionsInRange(env.DB, "2026-06-28", "2026-06-29");
    expect(rows.map((r) => r.work_date)).toEqual(["2026-06-29", "2026-06-28"]);
  });
});
```

**Step 6: Run → PASS** — `npm run test:int`
(If `?raw` import errors, confirm Vitest/Vite version; `?raw` is supported. As a fallback, inline the two SQL statements in `resetDb`.)

**Step 7: Commit** — `git commit -am "feat: D1 schema + session db helpers (tested)"`

---

### Task 8: Auth middleware (`functions/api/_middleware.ts`)

**Files:** Create `functions/api/_middleware.ts`, `test/int/middleware.int.test.ts`

**Step 1: Failing test** (call the middleware's `onRequest` directly)

```ts
import { describe, it, expect, vi } from "vitest";
import { env } from "cloudflare:test";
import { onRequest } from "../../functions/api/_middleware";

function ctx(headerKey: string | null) {
  const headers = new Headers();
  if (headerKey !== null) headers.set("X-Access-Key", headerKey);
  return {
    request: new Request("https://x/api/status", { headers }),
    env,
    next: vi.fn(async () => new Response("ok")),
  } as any;
}

describe("auth middleware", () => {
  it("rejects missing key with 401", async () => {
    const res = await onRequest(ctx(null));
    expect(res.status).toBe(401);
  });
  it("rejects wrong key with 401", async () => {
    const res = await onRequest(ctx("nope"));
    expect(res.status).toBe(401);
  });
  it("passes correct key through to next()", async () => {
    const c = ctx("test-access-key"); // matches ACCESS_KEY binding in vitest.workers.config
    const res = await onRequest(c);
    expect(res.status).toBe(200);
    expect(c.next).toHaveBeenCalled();
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/_middleware.ts`**

```ts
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
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: passcode auth middleware for /api"`

---

### Task 9: Check-in handler (`functions/api/checkin.ts`)

**Files:** Create `functions/api/checkin.ts`, `test/int/checkin.int.test.ts`

**Step 1: Failing test** (D1 from pool, Slack via `fetchMock`)

```ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestPost } from "../../functions/api/checkin";
import { getOpenSession } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}

beforeEach(async () => {
  await resetDb();
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

function post() {
  return onRequestPost({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);
}

describe("POST /api/checkin", () => {
  it("posts to Slack and opens a session", async () => {
    fetchMock
      .get("https://slack.com")
      .intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: true, ts: "1718000000.0001" }), { headers: { "content-type": "application/json" } });

    const res = await post();
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("in");
    expect(body.session.slack_ts).toBe("1718000000.0001");
    expect((await getOpenSession(env.DB))?.id).toBe(body.session.id);
  });

  it("refuses a second check-in with 409", async () => {
    fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
      .reply(200, JSON.stringify({ ok: true, ts: "1.1" }), { headers: { "content-type": "application/json" } });
    await post();
    const res = await post(); // no interceptor needed — should short-circuit before Slack
    expect(res.status).toBe(409);
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/checkin.ts`**

```ts
import { getOpenSession, createSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { workDate, localTime } from "../../lib/time";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const open = await getOpenSession(db);
  if (open) return json({ error: "already_checked_in", session: open }, 409);

  const now = new Date();
  const template = (await ctx.env.SETTINGS.get("checkin_template")) ?? "signing in at {time}";
  const time = localTime(now);
  const text = renderTemplate(template, { time });

  const result = await postMessage({
    token: ctx.env.SLACK_USER_TOKEN,
    channel: ctx.env.SLACK_CHANNEL_ID,
    text,
  });

  const session = await createSession(db, {
    work_date: workDate(now),
    checkin_at: now.toISOString(),
    checkin_local: time,
    slack_ts: result.ts,
  });
  return json({ status: "in", session }, 200);
};
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: /api/checkin posts to Slack and opens session"`

---

### Task 10: Check-out handler (`functions/api/checkout.ts`)

**Files:** Create `functions/api/checkout.ts`, `test/int/checkout.int.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { env, fetchMock } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestPost as checkin } from "../../functions/api/checkin";
import { onRequestPost as checkout } from "../../functions/api/checkout";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
beforeEach(async () => { await resetDb(); fetchMock.activate(); fetchMock.disableNetConnect(); });
afterEach(() => fetchMock.assertNoPendingInterceptors());

function slackReply(ts: string) {
  fetchMock.get("https://slack.com").intercept({ path: "/api/chat.postMessage", method: "POST" })
    .reply(200, JSON.stringify({ ok: true, ts }), { headers: { "content-type": "application/json" } });
}

describe("POST /api/checkout", () => {
  it("409 when not checked in", async () => {
    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(409);
  });

  it("threads the reply on the sign-in ts and closes the session", async () => {
    slackReply("100.1"); // for check-in
    await checkin({ request: new Request("https://x/api/checkin", { method: "POST" }), env } as any);

    // Assert checkout sends thread_ts = the sign-in ts
    fetchMock.get("https://slack.com").intercept({
      path: "/api/chat.postMessage", method: "POST",
      body: (b) => new URLSearchParams(b).get("thread_ts") === "100.1",
    }).reply(200, JSON.stringify({ ok: true, ts: "100.2" }), { headers: { "content-type": "application/json" } });

    const res = await checkout({ request: new Request("https://x/api/checkout", { method: "POST" }), env } as any);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("out");
    expect(body.session.status).toBe("closed");
    expect(body.session.duration_minutes).toBeGreaterThanOrEqual(0);
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/checkout.ts`**

```ts
import { getOpenSession, closeSession } from "../../lib/db";
import { postMessage } from "../../lib/slack";
import { renderTemplate } from "../../lib/templates";
import { localTime, minutesBetween } from "../../lib/time";
import { json } from "../../lib/http";
import type { Env } from "../../lib/env";

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const db = ctx.env.DB;
  const open = await getOpenSession(db);
  if (!open) return json({ error: "not_checked_in" }, 409);

  const now = new Date();
  const template = (await ctx.env.SETTINGS.get("checkout_template")) ?? "signing out at {time}";
  const time = localTime(now);
  const text = renderTemplate(template, { time });

  await postMessage({
    token: ctx.env.SLACK_USER_TOKEN,
    channel: ctx.env.SLACK_CHANNEL_ID,
    text,
    threadTs: open.slack_ts,
  });

  const session = await closeSession(db, open.id, {
    checkout_at: now.toISOString(),
    checkout_local: time,
    duration_minutes: minutesBetween(new Date(open.checkin_at), now),
  });
  return json({ status: "out", session }, 200);
};
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: /api/checkout threads reply and closes session"`

---

### Task 11: Status handler (`functions/api/status.ts`)

**Files:** Create `functions/api/status.ts`, `test/int/status.int.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestGet } from "../../functions/api/status";
import { createSession, closeSession } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
beforeEach(resetDb);

function get() {
  return onRequestGet({ request: new Request("https://x/api/status"), env } as any);
}

describe("GET /api/status", () => {
  it("reports 'out' with empty last30 when no data", async () => {
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("out");
    expect(body.last30).toEqual({ days: 0, totalMinutes: 0, avgMinutes: 0 });
  });

  it("reports 'in' when a session is open", async () => {
    await createSession(env.DB, { work_date: "2026-06-29", checkin_at: "2026-06-29T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
    const body = (await (await get()).json()) as any;
    expect(body.status).toBe("in");
    expect(body.open).not.toBeNull();
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/status.ts`**

```ts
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
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: /api/status with last-30-days headline"`

---

### Task 12: History handler (`functions/api/history.ts`)

**Files:** Create `functions/api/history.ts`, `test/int/history.int.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import schema from "../../migrations/0001_init.sql?raw";
import { onRequestGet } from "../../functions/api/history";
import { createSession, closeSession } from "../../lib/db";

async function resetDb() {
  await env.DB.prepare("DROP TABLE IF EXISTS sessions").run();
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
beforeEach(resetDb);

function get(qs: string) {
  return onRequestGet({ request: new Request("https://x/api/history" + qs), env } as any);
}

describe("GET /api/history", () => {
  it("400 on missing/invalid range", async () => {
    expect((await get("")).status).toBe(400);
    expect((await get("?from=bad&to=2026-06-29")).status).toBe(400);
  });

  it("returns sessions + summary for a range", async () => {
    for (const d of ["2026-06-28", "2026-06-29"]) {
      const s = await createSession(env.DB, { work_date: d, checkin_at: d + "T03:00:00Z", checkin_local: "09:00 am", slack_ts: "1" });
      await closeSession(env.DB, s.id, { checkout_at: d + "T11:00:00Z", checkout_local: "05:00 pm", duration_minutes: 480 });
    }
    const body = (await (await get("?from=2026-06-28&to=2026-06-29")).json()) as any;
    expect(body.sessions).toHaveLength(2);
    expect(body.summary).toEqual({ days: 2, totalMinutes: 960, avgMinutes: 480 });
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/history.ts`**

```ts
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
  const sessions = await getSessionsInRange(ctx.env.DB, from, to);
  return json({ from, to, sessions, summary: summarize(sessions) });
};
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: /api/history range query + summary"`

---

### Task 13: Settings handler (`functions/api/settings.ts`)

**Files:** Create `functions/api/settings.ts`, `test/int/settings.int.test.ts`

**Step 1: Failing test**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { onRequestGet, onRequestPut } from "../../functions/api/settings";

beforeEach(async () => {
  await env.SETTINGS.delete("checkin_template");
  await env.SETTINGS.delete("checkout_template");
});

describe("settings", () => {
  it("returns defaults when unset", async () => {
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.checkin_template).toBe("signing in at {time}");
    expect(body.checkout_template).toBe("signing out at {time}");
  });

  it("persists updates", async () => {
    await onRequestPut({
      request: new Request("https://x/api/settings", { method: "PUT", body: JSON.stringify({ checkin_template: "sign in {time}" }) }),
      env,
    } as any);
    const body = (await (await onRequestGet({ request: new Request("https://x/api/settings"), env } as any)).json()) as any;
    expect(body.checkin_template).toBe("sign in {time}");
  });
});
```

**Step 2: Run → FAIL**

**Step 3: Implement `functions/api/settings.ts`**

```ts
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
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: /api/settings get/put wording templates"`

---

## Phase 3 — Frontend PWA

### Task 14: Range presets module (`public/lib/ranges.js`) — TDD

**Files:** Create `public/lib/ranges.js`, `test/ranges.test.ts`

This is plain JS (ES module) so the browser can import it directly AND Vitest can test it.

**Step 1: Failing test** — `test/ranges.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { presetRange } from "../public/lib/ranges.js";

const now = new Date("2026-06-29T03:00:00Z"); // Dhaka 2026-06-29 09:00

describe("presetRange (Dhaka)", () => {
  it("today", () => expect(presetRange("today", now)).toEqual({ from: "2026-06-29", to: "2026-06-29" }));
  it("yesterday", () => expect(presetRange("yesterday", now)).toEqual({ from: "2026-06-28", to: "2026-06-28" }));
  it("this month", () => expect(presetRange("month", now)).toEqual({ from: "2026-06-01", to: "2026-06-29" }));
  it("last 30 days", () => expect(presetRange("last30", now)).toEqual({ from: "2026-05-31", to: "2026-06-29" }));
});
```

**Step 2: Run → FAIL** — `npx vitest run --config vitest.config.ts test/ranges.test.ts`

**Step 3: Implement `public/lib/ranges.js`**

```js
const OFFSET_MIN = 6 * 60; // Dhaka UTC+6

export function dhakaDate(date) {
  const s = new Date(date.getTime() + OFFSET_MIN * 60000);
  return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, "0")}-${String(s.getUTCDate()).padStart(2, "0")}`;
}

export function shift(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const s = new Date(Date.UTC(y, m - 1, d) + delta * 86400000);
  return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, "0")}-${String(s.getUTCDate()).padStart(2, "0")}`;
}

export function presetRange(preset, now = new Date()) {
  const today = dhakaDate(now);
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = shift(today, -1); return { from: y, to: y }; }
    case "month": return { from: today.slice(0, 8) + "01", to: today };
    case "last30": return { from: shift(today, -29), to: today };
    default: return { from: today, to: today };
  }
}
```

**Step 4: Run → PASS**

**Step 5: Commit** — `git commit -am "feat: client range presets (tested)"`

---

### Task 15: App shell — `public/index.html` + `public/styles.css`

**Files:** Create `public/index.html`, `public/styles.css`

**Step 1: Create `public/index.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Check-in</title>
  <link rel="manifest" href="/manifest.json" />
  <meta name="theme-color" content="#0f172a" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="Check-in" />
  <link rel="apple-touch-icon" href="/icons/icon-180.png" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <main id="app">
    <header><h1>Check-in</h1></header>

    <section class="hero">
      <button id="toggle" class="big-btn" disabled>…</button>
      <p id="statusLine" class="status-line"></p>
    </section>

    <section id="headline" class="card">
      <h2>Last 30 days</h2>
      <p id="headlineStats" class="big-stats">—</p>
    </section>

    <section class="history">
      <div class="filters" id="filters">
        <button data-preset="today">Today</button>
        <button data-preset="yesterday">Yesterday</button>
        <button data-preset="month">This month</button>
        <button data-preset="last30" class="active">Last 30 days</button>
        <button data-preset="custom">Custom</button>
      </div>
      <div id="customRange" class="custom-range hidden">
        <input type="date" id="fromDate" /> → <input type="date" id="toDate" />
        <button id="applyCustom">Apply</button>
      </div>
      <p id="rangeSummary" class="range-summary"></p>
      <ul id="dayList" class="day-list"></ul>
    </section>

    <button id="settingsBtn" class="settings-btn" aria-label="Settings">⚙</button>

    <dialog id="settingsDialog">
      <form method="dialog" id="settingsForm">
        <h2>Settings</h2>
        <label>Access passcode<input type="password" id="passcodeInput" autocomplete="off" /></label>
        <label>Check-in wording<input type="text" id="checkinTpl" placeholder="signing in at {time}" /></label>
        <label>Check-out wording<input type="text" id="checkoutTpl" placeholder="signing out at {time}" /></label>
        <menu>
          <button value="cancel">Cancel</button>
          <button id="saveSettings" value="save">Save</button>
        </menu>
      </form>
    </dialog>

    <p id="toast" class="toast hidden"></p>
  </main>
  <script type="module" src="/app.js"></script>
</body>
</html>
```

**Step 2: Create `public/styles.css`**

```css
:root { --bg:#0f172a; --card:#1e293b; --in:#f59e0b; --out:#22c55e; --text:#e2e8f0; --muted:#94a3b8; }
* { box-sizing: border-box; }
body { margin:0; font-family:-apple-system,system-ui,sans-serif; background:var(--bg); color:var(--text);
  padding: env(safe-area-inset-top) 16px env(safe-area-inset-bottom); }
#app { max-width:480px; margin:0 auto; }
header h1 { text-align:center; font-size:1.25rem; }
.hero { display:flex; flex-direction:column; align-items:center; gap:12px; margin:24px 0; }
.big-btn { width:200px; height:200px; border-radius:50%; border:none; font-size:1.5rem; font-weight:700;
  color:#0b1220; background:var(--out); cursor:pointer; transition:transform .1s, background .2s; }
.big-btn:active { transform:scale(.97); }
.big-btn.in { background:var(--in); }
.big-btn:disabled { opacity:.6; }
.status-line { color:var(--muted); margin:0; }
.card { background:var(--card); border-radius:16px; padding:16px; margin:16px 0; }
.card h2 { margin:0 0 8px; font-size:.9rem; color:var(--muted); text-transform:uppercase; letter-spacing:.05em; }
.big-stats { font-size:1.3rem; margin:0; font-weight:600; }
.filters { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
.filters button { background:var(--card); color:var(--text); border:1px solid #334155; border-radius:999px;
  padding:6px 12px; font-size:.85rem; cursor:pointer; }
.filters button.active { background:#334155; }
.custom-range { display:flex; align-items:center; gap:8px; margin-bottom:12px; flex-wrap:wrap; }
.custom-range input { background:var(--card); color:var(--text); border:1px solid #334155; border-radius:8px; padding:6px; }
.range-summary { color:var(--muted); font-size:.85rem; }
.day-list { list-style:none; padding:0; margin:0; }
.day-list li { display:flex; justify-content:space-between; padding:10px 4px; border-bottom:1px solid #1f2a3a; font-variant-numeric:tabular-nums; }
.day-list .dur { font-weight:600; }
.settings-btn { position:fixed; bottom:16px; right:16px; width:48px; height:48px; border-radius:50%;
  background:var(--card); color:var(--text); border:1px solid #334155; font-size:1.2rem; }
dialog { background:var(--card); color:var(--text); border:none; border-radius:16px; width:90%; max-width:360px; }
dialog label { display:block; margin:12px 0; font-size:.9rem; }
dialog input { width:100%; margin-top:4px; padding:8px; border-radius:8px; border:1px solid #334155; background:var(--bg); color:var(--text); }
dialog menu { display:flex; justify-content:flex-end; gap:8px; padding:0; }
dialog button { padding:8px 14px; border-radius:8px; border:none; cursor:pointer; }
.toast { position:fixed; bottom:80px; left:50%; transform:translateX(-50%); background:#334155;
  padding:10px 16px; border-radius:8px; max-width:90%; text-align:center; }
.hidden { display:none; }
```

**Step 3: Verify it renders** — `npm run dev`, open the printed `http://localhost:8788`, confirm layout shows (button is disabled until app.js wires state in next task).

**Step 4: Commit** — `git commit -am "feat: PWA app shell (html + css)"`

---

### Task 16: App logic — `public/app.js`

**Files:** Create `public/app.js`

**Step 1: Create `public/app.js`**

```js
import { presetRange } from "/lib/ranges.js";

const API = "/api";
const KEY_STORE = "checkin.accessKey";
let state = { status: "out", open: null, activePreset: "last30" };

function accessKey() { return localStorage.getItem(KEY_STORE) || ""; }

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { "X-Access-Key": accessKey(), "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (res.status === 401) { toast("Wrong/missing passcode — open ⚙ settings"); throw new Error("unauthorized"); }
  return res;
}

function fmtDur(min) { const h = Math.floor(min / 60); const m = min % 60; return `${h}h ${String(m).padStart(2, "0")}m`; }

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 3000);
}

let timer = null;
function renderButton() {
  const btn = document.getElementById("toggle");
  const line = document.getElementById("statusLine");
  btn.disabled = false;
  if (state.status === "in") {
    btn.classList.add("in");
    const since = new Date(state.open.checkin_at);
    const tick = () => {
      const mins = Math.max(0, Math.round((Date.now() - since.getTime()) / 60000));
      btn.textContent = `SIGN OUT\n${fmtDur(mins)}`;
    };
    tick(); clearInterval(timer); timer = setInterval(tick, 30000);
    line.textContent = `In since ${state.open.checkin_local}`;
  } else {
    btn.classList.remove("in"); btn.textContent = "SIGN IN";
    clearInterval(timer); line.textContent = "Tap to check in";
  }
}

function renderHeadline(last30) {
  document.getElementById("headlineStats").textContent =
    `Avg ${fmtDur(last30.avgMinutes)} · ${last30.days} days · ${fmtDur(last30.totalMinutes)} total`;
}

async function loadStatus() {
  const data = await (await api("/status")).json();
  state.status = data.status; state.open = data.open;
  renderButton(); renderHeadline(data.last30);
}

async function loadHistory() {
  let range;
  if (state.activePreset === "custom") {
    const from = document.getElementById("fromDate").value;
    const to = document.getElementById("toDate").value;
    if (!from || !to) return;
    range = { from, to };
  } else {
    range = presetRange(state.activePreset, new Date());
  }
  const data = await (await api(`/history?from=${range.from}&to=${range.to}`)).json();
  document.getElementById("rangeSummary").textContent =
    `${range.from} → ${range.to} · ${data.summary.days} days · Avg ${fmtDur(data.summary.avgMinutes)} · Total ${fmtDur(data.summary.totalMinutes)}`;
  const ul = document.getElementById("dayList");
  ul.innerHTML = "";
  for (const s of data.sessions) {
    const li = document.createElement("li");
    const right = s.duration_minutes != null ? fmtDur(s.duration_minutes) : "open";
    li.innerHTML = `<span>${s.work_date} · ${s.checkin_local}${s.checkout_local ? " → " + s.checkout_local : ""}</span><span class="dur">${right}</span>`;
    ul.appendChild(li);
  }
}

async function toggle() {
  const btn = document.getElementById("toggle");
  btn.disabled = true;
  try {
    const path = state.status === "in" ? "/checkout" : "/checkin";
    const res = await api(path, { method: "POST" });
    if (!res.ok) { const e = await res.json().catch(() => ({})); toast(e.error || "Failed"); }
    await loadStatus(); await loadHistory();
  } catch (e) {
    toast("Network/Slack error");
  } finally {
    btn.disabled = false;
  }
}

function wireFilters() {
  document.getElementById("filters").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.activePreset = b.dataset.preset;
    document.querySelectorAll("#filters button").forEach((x) => x.classList.toggle("active", x === b));
    document.getElementById("customRange").classList.toggle("hidden", state.activePreset !== "custom");
    if (state.activePreset !== "custom") loadHistory();
  });
  document.getElementById("applyCustom").addEventListener("click", loadHistory);
}

async function openSettings() {
  document.getElementById("passcodeInput").value = accessKey();
  try {
    const s = await (await api("/settings")).json();
    document.getElementById("checkinTpl").value = s.checkin_template;
    document.getElementById("checkoutTpl").value = s.checkout_template;
  } catch {}
  document.getElementById("settingsDialog").showModal();
}

function wireSettings() {
  document.getElementById("settingsBtn").addEventListener("click", openSettings);
  document.getElementById("settingsForm").addEventListener("submit", async (e) => {
    if (e.submitter && e.submitter.value === "save") {
      localStorage.setItem(KEY_STORE, document.getElementById("passcodeInput").value.trim());
      try {
        await api("/settings", { method: "PUT", body: JSON.stringify({
          checkin_template: document.getElementById("checkinTpl").value,
          checkout_template: document.getElementById("checkoutTpl").value,
        })});
        toast("Saved");
        await loadStatus(); await loadHistory();
      } catch {}
    }
  });
}

async function init() {
  document.getElementById("toggle").addEventListener("click", toggle);
  wireFilters(); wireSettings();
  if (!accessKey()) { openSettings(); return; }
  try { await loadStatus(); await loadHistory(); }
  catch { /* unauthorized handled by toast */ }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

init();
```

**Step 2: Verify** — `npm run dev`; open app; with `.dev.vars` ACCESS_KEY set, enter the passcode in ⚙, confirm status loads. (Real Slack posting verified in Task 18.)

**Step 3: Commit** — `git commit -am "feat: PWA app logic (status, toggle, history, settings)"`

---

### Task 17: PWA manifest, icons, service worker

**Files:** Create `public/manifest.json`, `scripts/gen-icons.mjs`, `public/sw.js`; generate `public/icons/*.png`

**Step 1: Create `public/manifest.json`**

```json
{
  "name": "Office Check-in",
  "short_name": "Check-in",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#0f172a",
  "theme_color": "#0f172a",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

**Step 2: Create `scripts/gen-icons.mjs`**

```js
import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("public/icons", { recursive: true });

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="100%" height="100%" rx="${size * 0.22}" fill="#0f172a"/>
  <circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.3}" fill="#22c55e"/>
  <path d="M${size * 0.38} ${size * 0.5} L${size * 0.47} ${size * 0.59} L${size * 0.64} ${size * 0.4}"
        stroke="#0f172a" stroke-width="${size * 0.06}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

for (const size of [180, 192, 512]) {
  await sharp(Buffer.from(svg(size))).png().toFile(`public/icons/icon-${size}.png`);
  console.log("wrote", `public/icons/icon-${size}.png`);
}
```

**Step 3: Generate icons** — `npm run icons`
Expected: writes `icon-180.png`, `icon-192.png`, `icon-512.png`.

**Step 4: Create `public/sw.js`** (cache the shell; never cache `/api`)

```js
const CACHE = "checkin-v1";
const SHELL = ["/", "/index.html", "/styles.css", "/app.js", "/lib/ranges.js", "/manifest.json", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith("/api")) return; // always network for API
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
```

**Step 5: Verify** — `npm run dev`; in the browser devtools Application tab confirm the manifest loads and the service worker registers.

**Step 6: Commit** — `git commit -am "feat: PWA manifest, generated icons, service worker"`

---

## Phase 4 — Local end-to-end & deploy

### Task 18: Local end-to-end smoke (real Slack post)

**Step 1: Create `.dev.vars`** (gitignored) from `.dev.vars.example`, filling:
- `SLACK_USER_TOKEN` = `userOauthToken` from `creadentials.json`
- `TEST_MODE` = `true` (keep ON while testing)
- `SLACK_TEST_CHANNEL_ID` = `checkinTestChanlleId` from `creadentials.json`
- `SLACK_CHANNEL_ID` = leave empty while testing
- `ACCESS_KEY` = output of `openssl rand -hex 32`

**Step 2: Apply local migration** — `npm run db:local`
(If it prompts to create a local DB, accept.)

**Step 3: Run** — `npm run dev`

**Step 4: Manual smoke** (do this when you actually want a real check-in, since it posts to the live channel):
- Open the local URL, set the passcode (the `ACCESS_KEY`) in ⚙.
- Tap SIGN IN → confirm a `signing in at …` message appears in `#wpdev-checkin`.
- Tap SIGN OUT → confirm a `signing out at …` **threaded reply** on that message.
- Confirm the day appears in the list with a duration and the Last-30 headline updates.

**Step 5: Run full test suite** — `npm test` → all green.

**Step 6: Commit** (no code change expected; if any fixes were needed, commit them) — `git commit -am "test: local end-to-end verified"` (skip if nothing changed)

---

### Task 19: Provision Cloudflare + deploy

**Step 1: Authenticate** — `npx wrangler login`

**Step 2: Create D1** — `npx wrangler d1 create checkin-db`
→ copy the printed `database_id` into `wrangler.toml`.

**Step 3: Create KV** — `npx wrangler kv namespace create SETTINGS`
→ copy the printed `id` into `wrangler.toml`.

**Step 4: Apply remote migration** — `npm run db:remote`

**Step 5: First deploy** — `npm run deploy`
→ if asked, create the Pages project named `office-checkin-manager`. Note the `https://…pages.dev` URL.

**Step 6: Set production secrets** (per Pages project):
```bash
npx wrangler pages secret put SLACK_USER_TOKEN --project-name office-checkin-manager
npx wrangler pages secret put SLACK_CHANNEL_ID --project-name office-checkin-manager
npx wrangler pages secret put ACCESS_KEY --project-name office-checkin-manager
```
(Paste the same values used in `.dev.vars`.)

**Step 7: Redeploy** so secrets apply — `npm run deploy`

**Step 8: Install on iPhone**
- Open the `pages.dev` URL in Safari → Share → **Add to Home Screen**.
- Launch from the home screen, open ⚙, paste the `ACCESS_KEY` passcode.
- Do one real SIGN IN / SIGN OUT and confirm in Slack.

**Step 9: Final commit + tag**
```bash
git add -A
git commit -m "chore: production wrangler bindings configured"
git tag v1.0.0
```

---

## Done — v1 checklist
- [ ] One-tap check-in posts `signing in at {time}` as the user.
- [ ] One-tap check-out posts `signing out at {time}` as a threaded reply.
- [ ] History persisted in D1; survives phone cache clears.
- [ ] Last-30-days headline + filterable history (today/yesterday/month/last30/custom).
- [ ] Passcode gate on all `/api` calls.
- [ ] Configurable wording via ⚙.
- [ ] Installed to iPhone home screen.

## v2 backlog (not now)
CSV export · manual edit/add entries · "forgot to sign out" push reminder · one-click OAuth connect.
