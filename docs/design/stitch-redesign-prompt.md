# Office Check-in — Professional Redesign Brief for Google Stitch

A ready-to-paste prompt set for **Google Stitch** (stitch.withgoogle.com) to redesign the
Office Check-in Manager PWA with a professional visual identity, based on the app's current
feature set.

---

## How to use this with Stitch

1. In Stitch, start a new project and choose **Mobile** (the app is an installed iPhone PWA,
   single phone-width column). Use **Experimental / high-quality** mode for the best visuals.
2. Paste **Prompt 1 (Main screen)** first — it carries the full style system and the primary
   dashboard. Let Stitch generate, then refine with plain follow-ups ("make the hero bigger",
   "tighten the card spacing").
3. Then paste **Prompt 2** and **Prompt 3** in the same project to get the two dialogs, and
   **Prompt 4** for the first-run / empty states. Stitch keeps style context within a project.
4. To try a different look, swap the **STYLE** paragraph using one of the **Style variants**
   at the bottom — everything else stays the same.
5. Each prompt already ends with an **"also propose improvements"** line so Stitch pitches its
   own UX/visual ideas while keeping every feature.
6. **Upload the current-UI screenshots** (see below, in `screenshots/`) to Stitch as reference
   images so it understands the existing layout, states, and content before redesigning.

---

## The app in one line

A personal, single-user PWA where someone taps one big button to **sign in and out of work**
each day (which posts an attendance message to their team's Slack channel *as themselves*),
and which doubles as a **calm personal dashboard** of their hours — daily, weekly, monthly —
against a target. Used quickly, at a glance, each morning and evening on a phone.

---

## Current UI — reference screenshots

The app today (the "Warm Daylight" theme we're moving *away* from). Captured from the live
frontend so Stitch/the designer can see exactly what exists and what the redesign must cover.
Files live in [`screenshots/`](screenshots/).

| Screenshot | Shows |
|---|---|
| ![Signed out](screenshots/01-dashboard-signed-out.png) <br> `01-dashboard-signed-out.png` | The full dashboard, signed-out: hero **SIGN IN** button, Last 30 days, Month/Week totals, weekly chart with target line, history filters, day list, and the **10-per-page pager**. |
| ![Signed in](screenshots/02-hero-signed-in.png) <br> `02-hero-signed-in.png` | Signed-in state: hero turns clay, shows **SIGN OUT** + a live elapsed timer, "In since 9:04 am", and today's open row in the list. |
| ![Done](screenshots/03-hero-done-for-today.png) <br> `03-hero-done-for-today.png` | Done-for-today: muted **Signed out for today ✓**, "See you tomorrow", today's completed session recorded. |
| ![Banners](screenshots/04-test-mode-and-stale-banner.png) <br> `04-test-mode-and-stale-banner.png` | The **TEST MODE** badge and the dismissible **stale-day** banner ("You didn't sign out on …"). |
| ![Pagination](screenshots/05-history-pagination.png) <br> `05-history-pagination.png` | History **pagination** — page 2 of the day list with the `‹ Page N of M ›` pager. |
| ![Settings](screenshots/06-settings-dialog.png) <br> `06-settings-dialog.png` | Settings modal: passcode, wording templates, sign-out broadcast, target hours, weekend days, week start, manual-entry entry point, reset today. |
| ![Manual entry](screenshots/07-manual-entry-dialog.png) <br> `07-manual-entry-dialog.png` | Manual entry / backfill modal: mode segmented control, date, minute steppers, "never posted to Slack" note. |

---

## Primary style direction — "Twilight Focus"

A premium, dark, precise productivity tool. The signature is **the day arc**: a working day
has a shape (arrive → accumulate hours toward a target → leave), so a single dawn→dusk gradient
lives only on the hero button's progress ring and fills as the day fills. It keeps the "daylight"
soul of the original app but trades the cozy paper look for calm, professional restraint.

| Token | Value | Use |
|---|---|---|
| `bg` | `#141726` | Deep twilight indigo-charcoal base (not flat black), subtle lighter-toward-top depth |
| `surface` | `#1E2133` | Raised cards/panels, 18px radius, 1px hairline border `#2A2E44`, minimal shadow |
| `text` | `#ECEEF5` | Headings + numbers (near-white) |
| `muted` | `#8A90A8` | Labels + captions (small, uppercase, letter-spaced) |
| `arc` | `#F6B24A → #35C4A0` | **Signature gradient** — dawn-gold to living-teal, hero ring + active state ONLY |
| `good` | `#35C4A0` | Signed-in / at-or-over target (data) |
| `short` | `#E08A5B` | Under target / shortfall (data) |
| `weekend/empty` | `#3A3F58` | Weekends and days with no session |

- **Type:** a confident geometric grotesk for the big button label and stat numbers
  (Space Grotesk / Clash Display / General Sans), paired with a clean neutral UI face for body
  and labels (Inter / Geist). Big numbers feel architectural; everything else stays quiet.
  **All figures use tabular numerals.**
- **Feel:** generous spacing, one clear focal point (the button), data reading as a serene
  dashboard beneath. Premium restraint over decoration — no texture, no noise, no heavy shadows.

---

## Prompt 1 — Main screen (paste this first)

```
Design a mobile app screen for a personal office check-in and work-hours tracker — a single
phone-width column (~390px), an installed PWA shown full-screen, safe-area aware. It's a
single-user tool: the person taps one big button to sign in and out of work each day (which
posts to their team Slack), and the same screen is a calm personal dashboard of their hours.
Design for glanceability — used quickly each morning and evening.

STYLE — "Twilight Focus", a premium, dark, precise productivity tool:
- Background: deep twilight indigo-charcoal (#141726), NOT flat black, with subtle vertical
  depth (a touch lighter toward the top). No texture, no noise.
- Cards/surfaces: #1E2133 panels, 1px hairline borders (#2A2E44), 18px radius, minimal shadow.
- Text: near-white (#ECEEF5) for headings and numbers; muted lavender-grey (#8A90A8) for labels
  and captions (small, uppercase, letter-spaced). All numbers use tabular figures.
- Signature "day arc": a single gradient from dawn-gold (#F6B24A) to living-teal (#35C4A0),
  used ONLY on the hero button's circular progress ring and its active state — the ring fills
  as the working day accumulates toward the daily target. The shape of the day is the brand.
- Data accents, restrained: teal-green (#35C4A0) = signed-in / at-or-over target; warm clay
  (#E08A5B) = under target / shortfall; neutral grey = weekends and empty days.
- Type: a confident geometric grotesk (Space Grotesk / Clash Display) for the big button label
  and stat numbers, with a clean neutral face (Inter / Geist) for body and labels.
- Generous spacing, one clear focal point (the button), data as a serene dashboard beneath.

SCREEN CONTENT, top to bottom:
1. Header: small centered wordmark "Check-in". Optional tiny pill "TEST MODE" when applicable.
2. A conditional, dismissible amber notice: "You didn't sign out on Mon, Apr 14 — fix it
   anytime." with an × to close.
3. HERO (the focal point): one large circular button with the "day arc" progress ring around
   it. Show the SIGNED-IN state: label "SIGN OUT" with a live elapsed timer beneath it
   ("4h 12m"), the ring partly filled in the dawn-gold→teal gradient toward the day's target,
   a small caption below "In since 9:04 am", and a subtle "hold to confirm" hint.
4. "Last 30 days" summary card: a large value "Avg 8h 06m" with secondary text
   "· 21 days · 170h total".
5. A row of two compact stat cards: "Month total 148h 30m" and "Week total 32h 15m".
6. "This week" card: a 7-bar weekly hours chart (one bar per weekday, Sun–Sat labels), bars
   teal when at/over target and clay when under, weekends muted; a dashed horizontal "target"
   line across the chart; left/right chevrons to page between weeks; a stats line
   "Avg 8h 20m · Best 9h 10m · Low 6h 40m".
7. History section: a row of pill filter chips — Today, Yesterday, This month, Last 30 days
   (active), Custom; a summary line "Apr 1 → Apr 30 · 21 days · Avg 8h 06m · Total 170h"; a
   daily-average line colored green/red vs target; then a list of day rows — each row shows the
   date on the left ("Tue, Apr 15"), the times in the middle ("9:04 am → 6:10 pm"), and the
   duration in bold on the right ("8h 12m"). Manually-edited days show a small ✎ mark. The list
   is paginated at 10 days per page, with a small centered "‹ Page 1 of 3 ›" pager beneath it
   (arrows styled like the week nav; the pager is hidden when a range fits on one page).
8. A floating circular settings button (gear icon), bottom-right.

Make the signed-in hero the unmistakable centerpiece; keep the dashboard legible in one glance.

Also propose 2–3 tasteful improvements to the UX and visual hierarchy (better empty states,
clearer state transitions, a streak/consistency indicator, accessibility) while keeping every
feature listed above.
```

### Also design these hero states (follow-up prompt)

```
For the same "Twilight Focus" app, show the hero button in its other three states as a small
set of variants:
- Ready / signed out: label "SIGN IN", caption "Ready to start the day", ring empty.
- Done for today: muted, non-interactive, label "Signed out for today ✓", caption
  "See you tomorrow", ring fully complete.
- Loading: a quiet spinner with "Checking today…".
Keep the day-arc ring language consistent across all states.
```

---

## Prompt 2 — Settings dialog

```
Design a settings modal for the same dark "Twilight Focus" app (deep indigo #141726 base,
teal/gold accents, tabular numbers, hairline-bordered panels). A centered dialog / bottom sheet
titled "Settings" with grouped fields:
- Access passcode (password input)
- Check-in wording (text input, placeholder "signing in at {time}")
- Check-out wording (text input, placeholder "signing out at {time}")
- A toggle: "Also post sign-out to the channel"
- Target hours per day (number input with − / + steppers, e.g. 8)
- "Weekend days": a group of seven small day toggles (Sun, Mon, Tue, Wed, Thu, Fri, Sat)
- "Week starts on": a dropdown (Sunday … Saturday)
- Two secondary buttons: "Manual entry / backfill…" and a red-outlined "Reset today"
- Footer: a neutral "Cancel" and a teal-filled "Save"
Keep it clean, clearly grouped, and premium. Also suggest a tidier grouping or layout if you
see one, without dropping any field.
```

---

## Prompt 3 — Manual entry dialog

```
Design a "Manual entry" modal for the same dark "Twilight Focus" app. Contents:
- A segmented control at the top: "Check in" / "Check out" / "Full workday" (Full workday
  selected).
- A Date field.
- Two time fields, each with − and + minute steppers: "Check-in time" and "Check-out time".
- A small muted note: "Saved to this app only — never posted to Slack."
- Footer: "Cancel" and a teal-filled "Save".
Match the app's spacing, hairline borders, and tabular numerals.
```

---

## Prompt 4 — First-run & empty states (nice-to-have)

```
For the same "Twilight Focus" app, design two entry states:
1. First run / unlock: a calm centered passcode screen to unlock the app, with the wordmark
   "Check-in" and one line of reassurance about what the app does.
2. Empty dashboard (no history yet): the day-arc hero present and inviting, with an empty
   message like "No sessions yet — sign in to start your first day," and quiet placeholders
   where the stats and weekly chart will appear.
Keep the hero calm, not loud. Also propose how onboarding could teach the hold-to-confirm
gesture in one subtle step.
```

---

## Style variants (swap the STYLE paragraph)

**Light — "Daybreak"** (bright, airy, same signature):
```
STYLE — bright light theme: background #F7F8FB, white cards with 1px #E7E9F0 hairline borders,
ink text #14161D, muted labels #6B7280, the same dawn-gold (#F6B24A) → living-teal (#35C4A0)
"day arc" gradient on the hero ring, teal #35C4A0 for on-target and clay #E08A5B for shortfall.
Lots of whitespace, tabular numerals, geometric-grotesk display + Inter body. Everything else
identical.
```

**Elevated warm** (keep the current identity, sharpened):
```
STYLE — a refined warm theme: background #F4ECDC warm paper (NO texture or noise), ink #2F2718,
sage #5F8B67 = signed-in / over-target, clay #C06A3F = signed-out / under-target, honey #D8A24C
highlight, crisp cards with #E7DDC7 hairlines. Sharper than cozy: tighter type scale, stronger
hierarchy, more contrast, tabular numerals. Same "day arc" ring on the hero.
```

---

## Feature / component checklist (so nothing is missed)

Paste-ready prompts above already cover these — use this to verify Stitch's output.

- **Hero button** with 4 states: loading · sign-in (out) · signed-in (live timer + arc) · done
- **Hold-to-confirm** gesture affordance (a quick tap does nothing; a ~700ms hold fires it)
- **Stale banner** (forgot to sign out on a past day) — dismissible
- **TEST MODE** pill in the header
- **Last 30 days** headline: Avg · N days · Total
- **Month total** and **Week total** mini cards
- **Weekly chart**: 7 bars, target line, prev/next week nav, Avg · Best · Low
- **History filters**: Today / Yesterday / This month / Last 30 days / Custom (date range)
- **Range summary** + **daily average** (colored vs target)
- **Day list** rows: date · times · duration · ✎ manual mark
- **History pagination**: 10 days per page, `‹ Page N of M ›` pager (hidden when it fits on one page)
- **Settings dialog** (passcode, wording, sign-out broadcast, target hours, weekend days, week
  start, manual-entry entry point, reset today)
- **Manual entry dialog** (3 modes, date, time steppers, DB-only note)
- **Toast** for confirmations/errors
- **Settings FAB** (gear, bottom-right)

---

## Improvement opportunities (invite Stitch to weigh in)

Optional directions to hand Stitch — each keeps the current feature set, adds polish:

- **Consistency signals** — a streak ("12-day streak") or on-target rate, since the point of a
  personal tracker is your own patterns.
- **Day recap in the DONE state** — instead of just "✓", show the finished day: "8h 12m ·
  arrived 9:04 · left 6:10".
- **Tap a day row → day detail** — the sessions, source (auto/manual/Slack), quick edit.
- **Reuse the day-arc ring** for week/month progress, not just today.
- **Empty & first-run states** — currently implicit; make them intentional and welcoming.
- **Accessibility** — dark-mode contrast, visible focus states, reduced-motion, large tap
  targets on the steppers and chips.
- **Motion** — the arc filling on sign-in, numbers rolling up, the weekly bars rising once.

> Tip: append to any prompt — *"Also propose 2–3 tasteful improvements to UX and visual
> hierarchy while keeping every feature; show them as an alternate version."*
