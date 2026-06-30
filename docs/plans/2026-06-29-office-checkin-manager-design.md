# Office Check-in Manager — Design

**Date:** 2026-06-29
**Status:** Approved, ready for implementation

## Problem

At the office, team members check in/out by posting messages to the Slack
channel `#wpdev-checkin`: a top-level message like "signing in" on arrival,
and a **threaded reply** like "signing out" when leaving. Management's internal
tools read these messages and record each person's hours.

Two pain points:
1. It's manual — go to Slack, type the message, then later find that message and
   reply in its thread.
2. The data is owned only by management. The user has no personal view of their
   own daily duration, monthly average, etc.

## Goal

A personal **PWA** (added to the iPhone home screen) with essentially one button:
- Tap once → check in (post to Slack as the user).
- Tap again → check out (threaded reply to that day's sign-in message).
- Record every check-in/out so the **user owns their data**, with daily and
  monthly stats.

## Key constraints & decisions

- **Must post as the user, not a bot.** Management's tracker credits the *person*
  who posted. So we use a Slack **User token** (`xoxp-`) with the single scope
  `chat:write`. (An early mistake used a bot token `xoxb-`, which posts as the app
  and would not be credited — corrected to a user token.)
- **iPhone, no sideloading.** Hence a browser-based PWA installed to the home
  screen, not a native app.
- **Durable data.** iOS can evict a PWA's local storage under pressure, which
  would destroy the very history this tool exists to keep. So history lives in a
  server-side database, not only on the phone.
- **Platform:** Cloudflare (Pages + Functions + D1 + KV) — one free account,
  app and API on the same origin (no CORS), generous free tier that doesn't sleep.

## Slack details

- **Token acquisition (one-time):** create a Slack app → add `chat:write` under
  **User Token Scopes** → Install/Reinstall to Workspace ("Startise") → copy the
  **User OAuth Token** (`xoxp-`). May require a one-tap admin approval.
- **Channel:** target channel is `#wpdev-checkin`, but during testing a
  fail-safe `TEST_MODE` (default ON) forces all posts to a private test channel
  (`SLACK_TEST_CHANNEL_ID`). The production channel id is intentionally not
  stored anywhere while testing.
- **Check-in:** `chat.postMessage` with `channel`, `text` = `signing in at {time}`.
  Save the returned `ts` (message id).
- **Check-out:** `chat.postMessage` with `channel`, `text` = `signing out at {time}`,
  and `thread_ts` = the saved sign-in `ts` → posts as a reply in that thread.
- **Wording is configurable** (workspace accepts several phrasings, e.g.
  "signing in from office", "signing in", "sign in"). Default templates:
  `signing in at {time}` / `signing out at {time}`.
- **Time:** Bangladesh is UTC+6 with no DST, so local time = `UTC + 6h`
  (no timezone library needed). Format e.g. `09:00 am`.

## Architecture

One Cloudflare Pages project serves both the static PWA and the `/api/*`
Functions, so they share an origin.

```
iPhone home screen
   │ tap
   ▼
PWA (static: index.html / app.js / styles.css / manifest / sw.js)
   │ passcode in every request (same origin)
   ▼
Cloudflare Pages Functions  (functions/api/*)
   • holds Slack token + channel id (secrets)
   • posts to Slack as the user
   • reads/writes data
   ├── D1 (SQLite): sessions (check-in history)
   └── KV: message-wording templates
```

## Data model

**D1 table `sessions`:**

| column | meaning |
|---|---|
| `id` | row id (PK) |
| `work_date` | Dhaka date the session counts toward, `YYYY-MM-DD` |
| `checkin_at` | exact UTC timestamp of sign-in (ISO) |
| `checkin_local` | display text, e.g. `09:00 am` |
| `slack_ts` | sign-in message id → used to thread the sign-out |
| `checkout_at` | UTC timestamp of sign-out (null while open) |
| `checkout_local` | display text (null while open) |
| `duration_minutes` | computed on sign-out (null while open) |
| `status` | `open` or `closed` |

**KV:** message-wording templates (`checkin_template`, `checkout_template`).

**Secrets (env, not DB):** `SLACK_USER_TOKEN`, `SLACK_CHANNEL_ID`, `ACCESS_KEY`.

## API

All `/api/*` endpoints require the passcode header; constant-time compared
against `ACCESS_KEY`. No/invalid key → `401`.

- `GET /api/status` → current state (`in`/`out`), today's open session + live
  elapsed, **and the Last-30-days headline** (avg, days, total).
- `POST /api/checkin` → if not already open: post to Slack, insert row with
  `slack_ts`, return new status. Refuses if a session is already open.
- `POST /api/checkout` → find today's open row, post threaded reply, close row,
  compute `duration_minutes`. Refuses if nothing is open.
- `GET /api/history?from=YYYY-MM-DD&to=YYYY-MM-DD` → sessions in the (inclusive,
  Dhaka) range **plus** `{ days, totalMinutes, avgMinutes }`.
- `GET /api/settings`, `PUT /api/settings` → read/update wording templates.

The source of truth for "in or out" is always the open DB row, so the UI is
correct even on a fresh phone or after clearing Safari.

## Frontend (PWA)

Single screen:
- **Hero button.** OUT: green, "SIGN IN". IN: amber/red, "SIGN OUT" + a live
  timer counting from `checkin_at`.
- **Status line:** e.g. "Today: in at 09:00 am".
- **Headline card (always visible):** Last 30 days — avg, days, total.
- **Filter bar:** `Today | Yesterday | This month | Last 30 days | Custom`.
  Presets are converted client-side into `from`/`to` and hit the one
  range-based history endpoint. Custom = two date pickers.
- **Per-range summary** above the day list: days, avg, total.
- **Day list:** date, in→out, duration (scrollable).
- **Settings (⚙):** passcode (first run, stored on phone) + wording templates.

**Behavior:** on open, call `GET /api/status` and render the true state. Taps are
optimistic with a spinner, reconciled by the server response; on failure, revert
and show the error. Live timer ticks client-side.

**Install:** `manifest.json` + icons + service worker enable iOS "Add to Home
Screen" full-screen launch. The SW caches the app shell for instant load; API
calls always hit the network (can't post to Slack offline → shows an error).

**Average definition:** total worked time ÷ number of days that had a session
(average over days actually worked, not diluted by days off).

## Security

- **Passcode gate** on every `/api/*` call; constant-time compare vs `ACCESS_KEY`.
- **Strong random key** (not a short PIN), since it guards "post as me." Stored on
  the phone once.
- **Secrets server-side only** (Cloudflare encrypted secrets); never in code, on
  the phone, or in git.
- **`.gitignore`** excludes `creadentials.json`, `*token*.txt`, `.dev.vars`, etc.
- **Minimal Slack scope:** `chat:write` only.
- **No double-posts:** check-in refuses if already open; check-out refuses if none
  open.
- **Same-origin + HTTPS** by default.

## Tech stack

- Frontend: plain HTML + CSS + vanilla JS (no framework).
- Backend: Cloudflare Pages Functions (TypeScript), `functions/api/*`.
- Data: D1 (SQLite) + KV.
- Tooling: Wrangler CLI, `wrangler.toml`, SQL migration.

## One-time setup

1. Create D1 database + KV namespace; bind in `wrangler.toml`.
2. Apply schema migration.
3. Set secrets: `SLACK_USER_TOKEN`, `SLACK_CHANNEL_ID`, `ACCESS_KEY`.
4. `wrangler pages deploy` → get a `https://…pages.dev` URL.
5. Open on iPhone → enter passcode → Add to Home Screen.

## v1 scope

In: one-tap check-in/out, durable history, daily + monthly stats, Last-30-days
average, range filtering (today / yesterday / this month / last 30 days / custom),
passcode gate, configurable wording.

## Deferred to v2

CSV/data export, manual edit/add of past entries, "forgot to sign out" push
reminder (iOS web push), one-click OAuth "Connect Slack" flow.
