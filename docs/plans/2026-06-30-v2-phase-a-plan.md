# v2 Phase A — State Machine, Safety, Idempotency — Plan

> **For Claude:** REQUIRED SUB-SKILL: superpowers:executing-plans / subagent-driven-development.

**Goal:** Add a once-per-day state machine (relaxed in test mode), stale-previous-day handling, a single-open-session idempotency guarantee, a "reset today" testing aid, hold-to-confirm on the button, and an "also broadcast sign-out" toggle.

**Architecture:** Same app (Cloudflare Pages + Functions + D1 + KV, vanilla PWA). Pure decision logic in `lib/state.ts`; new migration `0002`; handler updates; frontend gesture + 3-state button.

**Agreed behavior (from brainstorming 2026-06-30):**
- Button states: **OUT** ("SIGN IN") → **IN** ("SIGN OUT" + timer) → **DONE** ("Signed out for today ✓", disabled; resets to OUT next day).
- **Test mode relaxes DONE:** when `isTestMode(env)` is true, a day never reaches DONE — after sign-out it returns to OUT so we can re-test. Also surface a **TEST MODE** badge.
- **Stale previous-day open session** does not count as "in" today: today shows OUT, and the old open row is marked `abandoned` (incomplete) when the user next signs in. Nothing auto-posts. (Fixing the incomplete day is Phase B.)
- **Idempotency:** DB enforces at most one `status='open'` row ever.
- **Reset today:** deletes today's rows from D1 only; never touches Slack.
- **Hold-to-confirm:** button fires only after a ~700ms press-and-hold.
- **Broadcast toggle:** setting `broadcast_signout` adds Slack `reply_broadcast` on sign-out.
- Defaults: weekend Fri/Sat, target 8h, week-start Sun (used by Phase C; not Phase A).

---

## Task A1: Pure state-machine logic (`lib/state.ts`) — TDD

**Files:** Create `lib/state.ts`, `test/state.test.ts`

**Step 1: Failing test** — `test/state.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { deriveStatus, canCheckIn } from "../lib/state";

const today = "2026-06-30";
const openToday = { work_date: today };
const openStale = { work_date: "2026-06-29" };

describe("deriveStatus", () => {
  it("IN when there is an open session today", () => {
    expect(deriveStatus({ open: openToday, today, hasClosedToday: false, testMode: false }))
      .toEqual({ state: "in", todayOpen: true, staleOpen: false });
  });
  it("DONE when closed today and not test mode", () => {
    expect(deriveStatus({ open: null, today, hasClosedToday: true, testMode: false }).state).toBe("done");
  });
  it("OUT (not DONE) when closed today but test mode on", () => {
    expect(deriveStatus({ open: null, today, hasClosedToday: true, testMode: true }).state).toBe("out");
  });
  it("OUT today with staleOpen flag when only open session is from a previous day", () => {
    expect(deriveStatus({ open: openStale, today, hasClosedToday: false, testMode: false }))
      .toEqual({ state: "out", todayOpen: false, staleOpen: true });
  });
});

describe("canCheckIn", () => {
  it("blocks a second check-in while open today", () => {
    expect(canCheckIn({ open: openToday, today, hasClosedToday: false, testMode: false }))
      .toEqual({ allowed: false, reason: "already_checked_in" });
  });
  it("blocks a second sign-in after DONE in production", () => {
    expect(canCheckIn({ open: null, today, hasClosedToday: true, testMode: false }))
      .toEqual({ allowed: false, reason: "already_done_today" });
  });
  it("allows repeated sign-ins in test mode even after closing", () => {
    expect(canCheckIn({ open: null, today, hasClosedToday: true, testMode: true }))
      .toEqual({ allowed: true });
  });
  it("allows sign-in and abandons a stale previous-day open session", () => {
    expect(canCheckIn({ open: openStale, today, hasClosedToday: false, testMode: false }))
      .toEqual({ allowed: true, abandonStale: true });
  });
});
```

**Step 2: Run → FAIL** (`npx vitest run --config vitest.config.ts test/state.test.ts`)

**Step 3: Implement `lib/state.ts`**

```ts
export interface OpenLike { work_date: string }

export function deriveStatus(opts: {
  open: OpenLike | null;
  today: string;
  hasClosedToday: boolean;
  testMode: boolean;
}): { state: "in" | "out" | "done"; todayOpen: boolean; staleOpen: boolean } {
  const { open, today, hasClosedToday, testMode } = opts;
  const todayOpen = !!open && open.work_date === today;
  const staleOpen = !!open && open.work_date !== today;
  let state: "in" | "out" | "done";
  if (todayOpen) state = "in";
  else if (hasClosedToday && !testMode) state = "done";
  else state = "out";
  return { state, todayOpen, staleOpen };
}

export function canCheckIn(opts: {
  open: OpenLike | null;
  today: string;
  hasClosedToday: boolean;
  testMode: boolean;
}): { allowed: boolean; reason?: "already_checked_in" | "already_done_today"; abandonStale?: boolean } {
  const { open, today, hasClosedToday, testMode } = opts;
  if (open && open.work_date === today) return { allowed: false, reason: "already_checked_in" };
  if (open && open.work_date !== today) return { allowed: true, abandonStale: true };
  if (hasClosedToday && !testMode) return { allowed: false, reason: "already_done_today" };
  return { allowed: true };
}
```

**Step 4: Run → PASS. Step 5: Commit** `feat: pure daily state-machine logic`

---

## Task A2: Slack `reply_broadcast` (`lib/slack.ts`) — TDD

**Files:** Modify `lib/slack.ts`, `test/slack.test.ts`

**Step 1:** Add a failing test asserting that `postMessage({..., threadTs:"1.5", replyBroadcast:true})` sets body `reply_broadcast=true`, and that without it the key is absent.

**Step 2:** Run → FAIL.

**Step 3:** Add an optional `replyBroadcast?: boolean` to `postMessage`'s opts; when true AND `threadTs` present, `body.set("reply_broadcast", "true")`.

**Step 4:** PASS. **Step 5:** Commit `feat: optional reply_broadcast on Slack post`.

---

## Task A3: Migration + DB helpers — TDD (int)

**Files:** Create `migrations/0002_state_machine.sql`; modify `lib/db.ts`; create `test/int/state-db.int.test.ts`

**Step 1: `migrations/0002_state_machine.sql`**

```sql
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open ON sessions(status) WHERE status='open';
```

**IMPORTANT:** the shared int-test `resetDb()` helper (`test/int/helpers.ts`) splits `0001_init.sql`. Update it to also apply `0002_state_machine.sql` after `0001` so tests get the index.

**Step 2: `lib/db.ts` additions** (write failing int tests first in `test/int/state-db.int.test.ts`):

```ts
export async function hasClosedSessionOn(db: D1Database, workDate: string): Promise<boolean> {
  const row = await db.prepare(
    `SELECT 1 FROM sessions WHERE work_date=? AND status='closed' LIMIT 1`
  ).bind(workDate).first();
  return !!row;
}

export async function abandonSession(db: D1Database, id: number): Promise<void> {
  await db.prepare(`UPDATE sessions SET status='abandoned' WHERE id=?`).bind(id).run();
}

export async function deleteSessionsOn(db: D1Database, workDate: string): Promise<number> {
  const res = await db.prepare(`DELETE FROM sessions WHERE work_date=?`).bind(workDate).run();
  return res.meta.changes ?? 0;
}
```

Tests must cover: `hasClosedSessionOn` true/false; `abandonSession` flips status so `getOpenSession` returns null; the unique index rejects a second open insert (expect the second `createSession` to throw); `deleteSessionsOn` removes a day's rows and returns the count.

**Step 3-5:** Implement, run `npm run test:int` → PASS, commit `feat: state-machine db helpers + one-open index`.

---

## Task A4: Handlers — TDD (int, both modes via env override)

**Files:** modify `functions/api/checkin.ts`, `checkout.ts`, `status.ts`, `settings.ts`; create `functions/api/reset-today.ts`; tests in the existing/added int files.

Int tests call handlers directly, so **vary mode by spreading env**: production behavior → `{ ...env, TEST_MODE: "false", SLACK_CHANNEL_ID: "C_PROD_CH" }`; test-mode behavior → `env` as-is (TEST_MODE unset = on).

**checkin.ts:** compute `today = workDate(now)`, `open = getOpenSession(db)`, `hasClosedToday = hasClosedSessionOn(db, today)`, `testMode = isTestMode(env)`. Run `canCheckIn(...)`:
- not allowed → `409 { error: reason }`.
- `abandonStale` → `await abandonSession(db, open.id)` before posting.
Then resolveChannel → post → createSession. Wrap `createSession` so a unique-index violation returns `409 { error: "already_checked_in" }` instead of a 500.

**checkout.ts:** only operate on **today's** open session: `const open = await getOpenSession(db); if (!open || open.work_date !== today) return 409 not_checked_in;`. Read `broadcast_signout` from KV (default `"false"`); pass `replyBroadcast: setting === "true"` to `postMessage`.

**status.ts:** compute `open`, `today`, `testMode`; `hasClosedToday` only when needed; use `deriveStatus`. Return `{ status: state, open: todayOpen ? open : null, staleOpen: staleOpen ? open : null, testMode, today, now, last30 }`.

**reset-today.ts (new):** `onRequestPost` → `await deleteSessionsOn(db, workDate(new Date()))` → return `{ ok: true, deleted, status: "out" }`. No Slack.

**settings.ts:** add `broadcast_signout` (KV, default `"false"`) to GET and PUT (accept only `"true"`/`"false"`).

Tests to add/adjust:
- checkin: prod second sign-in after close → 409 `already_done_today`; test-mode second sign-in after close → 200; stale open → sign-in succeeds and the stale row becomes `abandoned`.
- checkout: stale-only open → 409 `not_checked_in`; broadcast setting `true` → body has `reply_broadcast=true`.
- status: returns `testMode` and `staleOpen` correctly (prod vs test env override; stale row present).
- reset-today: with one open + one closed today → after reset, `getSessionsInRange(today,today)` empty and status `out`.
- settings: broadcast toggle round-trips.

Commit per coherent group; final `npm test` green.

---

## Task A5: Frontend — hold-to-confirm, 3-state, badge, banner, settings

**Files:** modify `public/index.html`, `public/styles.css`, `public/app.js`

- **3-state button** in `renderButton()`: `in`→amber "SIGN OUT"+timer; `out`→green "SIGN IN"; `done`→neutral, disabled, "Signed out for today ✓". DONE skips hold.
- **Hold-to-confirm:** replace the click handler. On `pointerdown` (when actionable), start a ~700ms timer and a CSS fill/ring; `pointerup`/`pointerleave`/`pointercancel` before completion cancels; completion calls the existing toggle. Keep `aria` + a short "hold to confirm" hint.
- **TEST MODE badge:** if `status.testMode`, show a small fixed badge "TEST MODE → test channel".
- **Stale banner:** if `status.staleOpen`, show "You didn't sign out on {staleOpen.work_date} — you can fix it later." (Phase B wires the fix.)
- **Settings sheet additions:** a "Also post sign-out to the channel" checkbox bound to `broadcast_signout` (GET/PUT settings), and a "Reset today" button → confirm() → `POST /api/reset-today` → reload status/history.
- `loadStatus()` parses the new fields; `toggle()` unchanged except it's invoked by the hold gesture; add `resetToday()`.

**Verify:** `npm test` green; `node --check public/app.js`; browser smoke (serve `public/`, no passcode → shell + settings open, no `/api` call; then optionally set a fake passcode and confirm the hold gesture fills/cancels). Commit `feat: 3-state button, hold-to-confirm, test-mode badge, reset-today, broadcast toggle`.

---

## After Phase A
Redeploy (remote migration `0002` first), keep `TEST_MODE` on, smoke-test on the test channel. Then Phase B (manual backfill) and Phase C (weekly chart + calendar summaries + work-target settings).
