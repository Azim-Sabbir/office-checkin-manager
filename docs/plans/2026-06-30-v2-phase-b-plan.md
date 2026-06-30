# v2 Phase B — Manual Entry / Backfill — Plan

> **For Claude:** REQUIRED SUB-SKILL: subagent-driven-development.

**Goal:** Let the user manually add/correct attendance for any day in the last 30 — Check-in / Check-out / Full-workday modes, exact-minute times, and a choice of "Adjust only" (local history) vs "Send to Slack".

**Architecture:** Same app. New pure validation (`lib/manual.ts`) + time helpers; migration `0003` (per-day open index + `source` column); new `POST /api/manual` handler; a manual-entry dialog in the PWA.

**Agreed decisions (brainstorm 2026-06-30):**
- "Send to Slack" respects TEST MODE (manual posts go to the test channel).
- Idempotency index relaxes from one-open-ever → **one open per day**.
- Adjust-only records have no Slack message (no thread); a later Slack sign-out on such a day posts a normal (non-threaded) message.
- Full-workday "replace" deletes that date's local rows first; never deletes Slack messages.
- Manual records are tagged `source='manual'` and flow into stats automatically.
- Times are Dhaka local (UTC+6, no DST). Date range: `[today-30, today]`.

---

## Task B1: Time helpers + pure validation — TDD (unit)

**Files:** modify `lib/time.ts`; create `lib/manual.ts`, `test/manual.test.ts`; extend `test/time.test.ts`.

**`lib/time.ts` add:**
```ts
// Dhaka local date 'YYYY-MM-DD' + 'HH:MM' -> the UTC instant (UTC+6, no DST).
export function dhakaToUtc(dateStr: string, hm: string): Date {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - 6 * 60 * 60 * 1000);
}
// 'HH:MM' (24h) -> '09:11 am'
export function formatHM12(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return formatTime12(h, m);
}
```
Tests: `dhakaToUtc("2026-06-30","09:11").toISOString()` === `"2026-06-30T03:11:00.000Z"`; `formatHM12("09:11")`==="09:11 am", `formatHM12("18:05")`==="06:05 pm".

**`lib/manual.ts`:**
```ts
import { shiftDate } from "./time";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export type ManualMode = "checkin" | "checkout" | "fullday";
export type ManualError = "invalid_mode" | "invalid_date" | "invalid_time" | "missing_time" | "invalid_range";

export function validateManual(input: {
  mode: string;
  date: string;
  checkinTime?: string;
  checkoutTime?: string;
  today: string;
}): { ok: true; mode: ManualMode } | { ok: false; error: ManualError } {
  const { mode, date, checkinTime, checkoutTime, today } = input;
  if (mode !== "checkin" && mode !== "checkout" && mode !== "fullday") return { ok: false, error: "invalid_mode" };
  if (!DATE.test(date)) return { ok: false, error: "invalid_date" };
  if (date > today || date < shiftDate(today, -30)) return { ok: false, error: "invalid_date" };
  const needCheckin = mode === "checkin" || mode === "fullday";
  const needCheckout = mode === "checkout" || mode === "fullday";
  if (needCheckin && !checkinTime) return { ok: false, error: "missing_time" };
  if (needCheckout && !checkoutTime) return { ok: false, error: "missing_time" };
  if (checkinTime && !HM.test(checkinTime)) return { ok: false, error: "invalid_time" };
  if (checkoutTime && !HM.test(checkoutTime)) return { ok: false, error: "invalid_time" };
  if (mode === "fullday" && checkinTime! >= checkoutTime!) return { ok: false, error: "invalid_range" };
  return { ok: true, mode };
}
```
Tests cover: each mode happy path; date out of range (future, >30d ago) → invalid_date; bad HH:MM → invalid_time; missing required time → missing_time; fullday out<=in → invalid_range; (string compare of zero-padded HH:MM is correct for same-day ordering).

Commit: `feat: manual-entry time helpers + validation`.

---

## Task B2: Migration 0003 + db helpers — TDD (int)

**Files:** create `migrations/0003_manual.sql`; modify `lib/db.ts`, `test/int/helpers.ts`; create `test/int/manual-db.int.test.ts`.

**`migrations/0003_manual.sql`:**
```sql
DROP INDEX IF EXISTS idx_one_open;
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_per_day ON sessions(work_date) WHERE status='open';
ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'auto';
```
Update `test/int/helpers.ts` `resetDb()` to also apply `0003` (after `0001`,`0002`).

**`lib/db.ts`:**
- Add `source: string` to the `Session` interface.
- Extend `createSession` to accept an optional `source` (default `'auto'`) and insert it. Keep `slack_ts` (callers pass `''` when there is no Slack message).
- Add:
```ts
export async function getOpenSessionOn(db, workDate): Promise<Session | null> {
  return db.prepare(`SELECT * FROM sessions WHERE work_date=? AND status='open' ORDER BY id DESC LIMIT 1`).bind(workDate).first<Session>();
}
export async function insertCompletedSession(db, s: {
  work_date; checkin_at; checkin_local; slack_ts; checkout_at; checkout_local; duration_minutes; source;
}): Promise<Session> {
  return db.prepare(`INSERT INTO sessions (work_date,checkin_at,checkin_local,slack_ts,checkout_at,checkout_local,duration_minutes,status,source) VALUES (?,?,?,?,?,?,?, 'closed', ?) RETURNING *`)
    .bind(s.work_date,s.checkin_at,s.checkin_local,s.slack_ts,s.checkout_at,s.checkout_local,s.duration_minutes,s.source).first<Session>();
}
```

**IMPORTANT — index change affects an existing test.** The A3 test asserting "a second open insert is rejected" must use the **same `work_date`** for both opens (per-day index now). Add a new test that two opens on **different dates** are allowed. Update the helpers/tests so the suite reflects per-day uniqueness.

Tests for B2: `getOpenSessionOn` returns the right date's open row; `insertCompletedSession` stores a closed row with `source='manual'`; `createSession` defaults `source='auto'` and accepts `'manual'`; per-day index rejects two opens same date but allows different dates.

Commit: `feat: per-day open index, source column, manual db helpers`.

---

## Task B3: `POST /api/manual` handler — TDD (int)

**Files:** create `functions/api/manual.ts`; tests in `test/int/manual.int.test.ts`.

**Body:** `{ mode, date, checkinTime?, checkoutTime?, sendSlack }`.

**Logic:**
1. Parse JSON; `today = workDate(new Date())`; run `validateManual(...)`. On error → `400 { error }`.
2. `testMode`/`resolveChannel(env)` for any Slack posts (guard with the existing `config_error` 500 pattern).
3. Helper `post(text, threadTs?)` wrapping `postMessage` → on throw return `502 { error: "slack_failed", detail }`.
4. By mode:
   - **checkin:** if `getOpenSessionOn(db,date)` exists → `409 { error: "already_checked_in" }`. Else: `checkin_at=dhakaToUtc(date,checkinTime)`, `checkin_local=formatHM12(checkinTime)`. If `sendSlack`: `ts = (await post(renderTemplate(checkinTpl,{time:checkin_local}))).ts` else `ts=""`. `createSession({work_date:date, checkin_at:checkin_at.toISOString(), checkin_local, slack_ts:ts, source:"manual"})`. Return `{ ok:true, session }`.
   - **checkout:** `open = getOpenSessionOn(db,date)`; if none → `409 { error: "not_checked_in" }`. `checkout_at=dhakaToUtc(date,checkoutTime)`; if `checkout_at <= new Date(open.checkin_at)` → `400 { error:"invalid_range" }`. `checkout_local=formatHM12(checkoutTime)`, `duration=minutesBetween(new Date(open.checkin_at),checkout_at)`. If `sendSlack`: `post(renderTemplate(checkoutTpl,{time:checkout_local}), open.slack_ts || undefined)` (thread only if slack_ts non-empty). `closeSession(open.id,{...})`. Return session.
   - **fullday:** `checkin_at=dhakaToUtc(date,checkinTime)`, `checkout_at=dhakaToUtc(date,checkoutTime)` (validation already ensured out>in). `await deleteSessionsOn(db,date)` (replace). If `sendSlack`: `ts=(await post(signinText)).ts; await post(signoutText, ts)` else `ts=""`. `insertCompletedSession({..., slack_ts:ts, duration_minutes:minutesBetween(checkin_at,checkout_at), source:"manual"})`. Return session.

Read templates from KV (`checkin_template`/`checkout_template`) with the same defaults as the live handlers.

**Tests (vary testMode by spreading env where relevant):**
- checkin adjust-only (`sendSlack:false`): NO Slack interceptor registered → must not post; row saved with `source='manual'`, `slack_ts=''`, status open.
- checkin send-to-slack: Slack intercepted, text contains the chosen time; `slack_ts` saved.
- checkout adjust-only completes an open manual row → closed, duration computed from the two times.
- checkout with no open row on that date → 409 `not_checked_in`.
- checkout time before checkin → 400 `invalid_range`.
- fullday adjust-only: replaces existing rows (seed a row first, assert it's gone), inserts one closed `source='manual'` row with correct duration.
- fullday send-to-slack: TWO posts (sign-in then a threaded sign-out on the first ts).
- validation passthrough: invalid date/time/range → 400 with the right error.
- Slack failure path (ok:false) on a send-to-slack mode → 502, and (for checkin) no row created.

Commit per coherent group; `npm test` green, `npm run typecheck` clean.

---

## Task B4: Frontend — manual entry dialog

**Files:** modify `public/index.html`, `public/styles.css`, `public/app.js`.

- Add a **"Manual entry"** button in the settings/More area that opens a new `<dialog id="manualDialog">`.
- Dialog fields: mode radios (Check in / Check out / Full workday); a date input (`min = today-30`, `max = today`, default today); time input(s) shown per mode (`<input type="time">` for exact minutes) each with small **−/+ minute** buttons; and two submit buttons: **"Adjust only"** (sends `sendSlack:false`) and **"Send to Slack"** (`sendSlack:true`).
- On submit → `POST /api/manual` with the body → on success toast + reload status/history + close; on error toast a friendly message mapped from the error code (`invalid_range`→"Sign-out is before sign-in", `not_checked_in`→"No open sign-in on that day", `already_checked_in`→"That day already has an open sign-in", `invalid_date`/`invalid_time`/`missing_time`→"Check the date/time", `slack_failed`→detail).
- Compute `today` for min/max from the same Dhaka logic already in `public/lib/ranges.js` (`dhakaDate(new Date())`, `shift`).
- Optional nicety: in the history day list, show a small `✎` when `s.source === "manual"`.

**Verify:** `npm test` + `npm run typecheck` green; `node --check public/app.js`; browser smoke (serve `public/`): with a stubbed `/api/manual` (override fetch), open the dialog, switch modes (time fields show/hide), the −/+ buttons change the minute, and submit posts the expected body for both save choices; no console errors. Commit `feat: manual entry / backfill dialog`.

---

## After Phase B
Apply migration `0003` remote, redeploy (network-first SW already in place), smoke `/api/manual` on the test channel. Then Phase C (weekly chart + calendar summaries + work-target/weekend settings).
