# v2 Phase C — Weekly Chart + Summaries + Work-Schedule Settings — Plan

> **For Claude:** REQUIRED SUB-SKILL: subagent-driven-development.

**Goal:** Add a weekly bar chart, calendar Month/Week totals, a filter-driven Daily Avg (weekends excluded, colored vs target), and work-schedule settings (target hours, weekend days, week start).

**Architecture:** Reuse `GET /api/history` for data; add three settings keys to `/api/settings`; put all chart/summary math in a pure, unit-tested plain-JS module (`public/lib/week.js`); render in the PWA.

**Agreed decisions (brainstorm 2026-06-30):**
- **Daily Avg follows the selected history filter** (default last 30 days), excludes weekend days, completed days only, colored red (< target) / green (>= target).
- **Month Total** = current calendar month; **Week Total** = current week (per week-start). Neutral color.
- **Keep** the existing "Last 30 days" headline card; add the new cards/chart alongside.
- Defaults: target **8h** (480 min), weekend **Fri,Sat** (`"5,6"`), week start **Sun** (`"0"`). Weekday numbering: 0=Sun … 6=Sat (JS `getUTCDay`).

---

## Task C1: Pure week/summary logic (`public/lib/week.js`) — TDD

**Files:** create `public/lib/week.js` (plain ESM), `test/week.test.ts`.

Plain JS so the browser imports it directly and Vitest (node) tests it. Implement:

```js
function parseDate(dateStr){ const [y,m,d]=dateStr.split("-").map(Number); return Date.UTC(y,m-1,d); }
function fmt(ms){ const s=new Date(ms); return `${s.getUTCFullYear()}-${String(s.getUTCMonth()+1).padStart(2,"0")}-${String(s.getUTCDate()).padStart(2,"0")}`; }

export function weekday(dateStr){ return new Date(parseDate(dateStr)).getUTCDay(); } // 0=Sun..6=Sat

export function weekStartDate(dateStr, weekStart){
  const diff = (weekday(dateStr) - weekStart + 7) % 7;
  return fmt(parseDate(dateStr) - diff*86400000);
}
export function weekRange(dateStr, weekStart){
  const from = weekStartDate(dateStr, weekStart);
  return { from, to: fmt(parseDate(from) + 6*86400000) };
}
export function monthRange(dateStr){
  const [y,m]=dateStr.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2,"0")}-01`;
  const lastDay = new Date(Date.UTC(y,m,0)).getUTCDate();
  return { from, to: `${y}-${String(m).padStart(2,"0")}-${String(lastDay).padStart(2,"0")}` };
}
export function parseWeekend(str){ return String(str ?? "5,6").split(",").map(Number).filter(n=>!Number.isNaN(n)); }
export function isWeekend(dateStr, weekendDays){ return weekendDays.includes(weekday(dateStr)); }

// sessions: [{work_date, duration_minutes}]
export function totalMinutes(sessions){
  return sessions.filter(s=>s.duration_minutes!=null).reduce((a,s)=>a+s.duration_minutes,0);
}
// Daily Avg: completed, weekend-excluded, distinct days
export function dailyAvg(sessions, weekendDays){
  const byDay = new Map();
  for(const s of sessions){
    if(s.duration_minutes==null || isWeekend(s.work_date, weekendDays)) continue;
    byDay.set(s.work_date, (byDay.get(s.work_date)||0)+s.duration_minutes);
  }
  const days = byDay.size;
  const total = [...byDay.values()].reduce((a,b)=>a+b,0);
  return { days, totalMinutes: total, avgMinutes: days? Math.round(total/days):0 };
}
const LABELS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
export function weekBars(weekFrom, sessions, weekendDays){
  const byDay = new Map();
  for(const s of sessions){ if(s.duration_minutes!=null) byDay.set(s.work_date,(byDay.get(s.work_date)||0)+s.duration_minutes); }
  const bars=[];
  for(let i=0;i<7;i++){
    const date=fmt(parseDate(weekFrom)+i*86400000);
    bars.push({ date, weekday: weekday(date), label: LABELS[weekday(date)], minutes: byDay.get(date)||0, isWeekend: isWeekend(date, weekendDays) });
  }
  const worked = bars.filter(b=>!b.isWeekend && b.minutes>0).map(b=>b.minutes);
  const sum = worked.reduce((a,b)=>a+b,0);
  return { bars, avg: worked.length? Math.round(sum/worked.length):0, best: worked.length? Math.max(...worked):0, low: worked.length? Math.min(...worked):0 };
}
```

**Tests** (`test/week.test.ts`, import from `../public/lib/week.js`): `weekday("2026-06-30")`===2 (Tue); `weekStartDate("2026-06-30", 0)`==="2026-06-28" (Sun); `weekRange("2026-06-30",0)`===`{from:"2026-06-28",to:"2026-07-04"}`; `monthRange("2026-06-15")`===`{from:"2026-06-01",to:"2026-06-30"}`; `parseWeekend("5,6")`===`[5,6]`; `isWeekend("2026-06-26",[5,6])`===true (Fri); `dailyAvg` excludes weekend rows and averages distinct non-weekend days; `weekBars` returns 7 bars in order with correct minutes/labels/isWeekend and avg/best/low over non-weekend worked days.

Commit `feat: pure weekly chart + summary logic`.

---

## Task C2: Work-schedule settings (`functions/api/settings.ts`) — TDD (int)

**Files:** modify `functions/api/settings.ts`; extend `test/int/settings.int.test.ts`.

Add three KV keys to GET (with defaults) and PUT (validated):
- `target_minutes` default `"480"` — PUT accepts an integer string in `[1, 1440]`.
- `weekend_days` default `"5,6"` — PUT accepts a comma list of integers each in `[0,6]` (or empty string for "no weekend").
- `week_start` default `"0"` — PUT accepts an integer string in `[0,6]`.
Keep the existing `checkin_template`/`checkout_template`/`broadcast_signout`. Invalid values are ignored (prior value kept), consistent with existing behavior.

GET returns all six keys. Tests: defaults present; valid PUT round-trips each; an out-of-range value (e.g. `target_minutes:"9999"`, `week_start:"9"`, `weekend_days:"5,9"`) is rejected (prior/default retained).

Commit `feat: work-schedule settings (target/weekend/week-start)`.

---

## Task C3: Frontend — weekly chart, summary cards, schedule settings

**Files:** modify `public/index.html`, `public/styles.css`, `public/app.js`.

Load `GET /api/settings` on init; parse `target_minutes` (int), `weekend_days` (via `parseWeekend`), `week_start` (int) into app state.

**Summary cards (calendar-fixed):** add a **Month Total** and **Week Total** card. On load, fetch `GET /api/history?from&to` for `monthRange(today)` and `weekRange(today, weekStart)`, render `totalMinutes(...)` as a duration (neutral color).

**Daily Avg (filter-driven):** in the existing per-range summary line (the one under the filter bar), compute `dailyAvg(sessions, weekendDays)` from the **currently selected range's** sessions and show it as "Daily Avg Xh Ym", **colored red if `< target_minutes`, green if `>=`**. Keep showing Days and Total there too. (Default filter is last30, so by default Daily Avg is the last-30 weekday average.)

**Weekly chart:** a new section with 7 bars for the selected week (default current week, `weekOffset=0`):
- Fetch `GET /api/history` for `weekRange(shiftDate(today, weekOffset*7), weekStart)`; build `weekBars(...)`.
- Render bars (inline SVG or flex divs) with height ∝ minutes, scaled so the **target line** is a clear horizontal baseline (scale max = `Math.max(target_minutes, maxBarMinutes)`); draw the target baseline.
- Color: weekend bars muted/gray; workday bars **red when `minutes < target_minutes`**, **green when `>=`**; zero-minute workdays show a faint empty bar. Day labels under each bar.
- Header: **Week Avg · Best · Low** (from `weekBars`), formatted as durations.
- **‹ / ›** buttons change `weekOffset` (‹ = older). Clamp `›` at the current week (`weekOffset` max 0); clamp `‹` to a reasonable bound (e.g. -12 weeks). Show "Loading week…" while the fetch is in flight.

**Settings UI additions:** in the settings dialog — a **Target hours** number input (step 0.5; convert hours↔`target_minutes` = round(hours*60)); **Weekend days** as 7 checkboxes (Sun…Sat, Fri+Sat checked by default) saved as the csv of checked day numbers; a **Week starts on** `<select>` (Sun…Sat). Save via PUT. After saving, re-fetch settings and re-render chart + summaries.

Keep the dark theme; dependency-free. Reuse `fmtDur`.

**Verify:** `npm test` + `npm run typecheck` green; `node --check public/app.js`; browser smoke (serve `public/`, stub `/api/settings` + `/api/history` via overridden fetch): confirm the chart renders 7 bars with the target baseline and correct coloring for a sample week, the Month/Week Total cards show, the Daily Avg in the per-range line is weekend-excluded and colored, the week ‹ › nav refetches and clamps at the current week, and the schedule settings round-trip. No console errors; screenshot the chart. Commit `feat: weekly chart, summary cards, work-schedule settings`.

---

## After Phase C
Redeploy (network-first SW auto-updates the frontend), smoke `/api/settings` + the chart on the live test deployment. That completes the feasible PDF feature set; remaining backlog: CSV export, "forgot to sign out" push reminder, OAuth connect — and the deliberate go-live on `#wpdev-checkin`.
