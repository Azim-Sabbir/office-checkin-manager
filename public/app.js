import { presetRange, dhakaDate, shift } from "/lib/ranges.js";
import { weekRange, monthRange, parseWeekend, totalMinutes, dailyAvg, weekBars } from "/lib/week.js";
import { paginate } from "/lib/paginate.js";

const DAY_PAGE_SIZE = 10;

const API = "/api";
const KEY_STORE = "checkin.accessKey";
const HOLD_MS = 700;
const WEEK_OFFSET_MIN = -12;
let state = {
  status: "out", open: null, staleOpen: null, testMode: false, loading: true, activePreset: "last30",
  // History list pagination (client-side; sessions cached from /history).
  daySessions: [], dayPage: 0,
  // Work-schedule settings (loaded from /api/settings).
  targetMinutes: 480, weekendDays: [5, 6], weekStart: 0,
  weekOffset: 0, weekLoading: false,
};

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

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
// "2026-04-15" -> "April 15, 2026"
function fmtDate(dateStr) { const [y, m, d] = String(dateStr).split("-").map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; }

const WDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
// "2026-04-15" -> "Tue, Apr 15"
function fmtShortDate(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return `${WDAYS[new Date(y, m - 1, d).getDay()]}, ${MON_ABBR[m - 1]} ${d}`;
}
function dowOf(dateStr) { const [y, m, d] = String(dateStr).split("-").map(Number); return new Date(y, m - 1, d).getDay(); }

// "09:04 am" -> "09:04" (24h, for the manual time <input>).
function to24(local) {
  const m = /(\d{1,2}):(\d{2})\s*(am|pm)/i.exec(local || "");
  if (!m) return "";
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[3])) h += 12;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

// Consecutive most-recent workdays (weekend-excluded) with a closed session.
function computeStreak(sessions, weekendDays, todayStr) {
  const closed = new Set(sessions.filter((s) => s.duration_minutes != null).map((s) => s.work_date));
  const isWknd = (d) => weekendDays.includes(dowOf(d));
  let cur = todayStr, count = 0;
  if (!isWknd(cur) && !closed.has(cur)) cur = shift(cur, -1); // today not logged yet — count up to yesterday
  for (let i = 0; i < 60; i++) {
    if (isWknd(cur)) { cur = shift(cur, -1); continue; }
    if (closed.has(cur)) { count++; cur = shift(cur, -1); } else break;
  }
  return count;
}
async function loadStreak() {
  try {
    const today = dhakaDate(new Date());
    const sessions = await fetchSessions(shift(today, -45), today);
    const n = computeStreak(sessions, state.weekendDays, today);
    const badge = document.getElementById("streakBadge");
    if (n >= 1) { document.getElementById("streakCount").textContent = String(n); badge.classList.remove("hidden"); }
    else badge.classList.add("hidden");
  } catch { /* ignore */ }
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 3000);
}

let timer = null;
// Inner button content lives in its own span so the hold-ring overlay isn't clobbered.
function setBtnContent(html) {
  const content = document.querySelector("#toggle .btn-content");
  if (content) content.innerHTML = html;
}
// Drive the day-arc progress ring (0–100% of the daily target).
function setArc(pct) {
  document.getElementById("dayArc").style.setProperty("--arc", Math.max(0, Math.min(100, pct)));
}

function renderButton() {
  const btn = document.getElementById("toggle");
  const line = document.getElementById("statusLine");
  const hint = document.getElementById("holdHint");
  const toTarget = document.getElementById("toTarget");
  btn.classList.remove("in", "done", "holding", "loading");
  btn.style.removeProperty("--hold");
  clearInterval(timer);
  toTarget.classList.add("hidden");

  if (state.loading) {
    btn.classList.add("loading");
    btn.disabled = true;
    btn.dataset.actionable = "false";
    hint.classList.add("hidden");
    setBtnContent(""); setArc(0);
    line.textContent = "Checking today…";
    return;
  }

  if (state.status === "in") {
    btn.classList.add("in");
    btn.disabled = false;
    btn.dataset.actionable = "true";
    hint.classList.remove("hidden");
    const since = new Date(state.open.checkin_at);
    const target = state.targetMinutes || 480;
    const tick = () => {
      const mins = Math.max(0, Math.round((Date.now() - since.getTime()) / 60000));
      setBtnContent(`<span class="btn-label" style="color:#fa746f">Sign Out</span><span class="btn-value">${fmtDur(mins)}</span>`);
      setArc((mins / target) * 100);
      const rem = target - mins;
      toTarget.textContent = rem > 0 ? `${fmtDur(rem)} to target` : "Target reached ✓";
      toTarget.classList.remove("hidden");
    };
    tick(); timer = setInterval(tick, 30000);
    line.textContent = `In since ${state.open.checkin_local}`;
  } else if (state.status === "done") {
    btn.classList.add("done");
    btn.disabled = true;
    btn.dataset.actionable = "false";
    hint.classList.add("hidden");
    setBtnContent(`<span class="material-symbols-outlined" style="font-size:44px;color:#54dcb7">task_alt</span><span class="btn-label" style="font-size:14px;color:#a3a9cf;margin-top:6px">Signed out</span>`);
    setArc(100);
    line.textContent = "See you tomorrow";
  } else {
    btn.disabled = false;
    btn.dataset.actionable = "true";
    hint.classList.remove("hidden");
    setBtnContent(`<span class="btn-label" style="font-size:26px;color:#54dcb7">Sign In</span>`);
    setArc(0);
    line.textContent = "Ready to start the day";
  }
}

function renderHeadline(last30) {
  document.getElementById("headlineStats").innerHTML =
    `Avg <span class="text-clay">${fmtDur(last30.avgMinutes)}</span>` +
    `<span class="block text-base font-normal text-on-surface-variant mt-1">${last30.days} days</span>`;
}

// --- Work-schedule settings + chart/summary ---

async function loadSchedule() {
  try {
    const s = await (await api("/settings")).json();
    const tm = parseInt(s.target_minutes, 10);
    state.targetMinutes = Number.isFinite(tm) && tm > 0 ? tm : 480;
    state.weekendDays = parseWeekend(s.weekend_days);
    const ws = parseInt(s.week_start, 10);
    state.weekStart = Number.isFinite(ws) && ws >= 0 && ws <= 6 ? ws : 0;
  } catch {
    /* keep defaults */
  }
}

async function fetchSessions(from, to) {
  const data = await (await api(`/history?from=${from}&to=${to}`)).json();
  return data.sessions || [];
}

async function loadSummaryCards() {
  const today = dhakaDate(new Date());
  const mr = monthRange(today);
  const wr = weekRange(today, state.weekStart);
  try {
    const [monthSessions, weekSessions] = await Promise.all([
      fetchSessions(mr.from, mr.to),
      fetchSessions(wr.from, wr.to),
    ]);
    document.getElementById("monthTotal").textContent = fmtDur(dailyAvg(monthSessions, state.weekendDays).avgMinutes);
    document.getElementById("weekTotal").textContent = fmtDur(dailyAvg(weekSessions, state.weekendDays).avgMinutes);
  } catch {
    /* unauthorized handled by toast */
  }
}

function setWeekNavState() {
  document.getElementById("weekPrev").disabled = state.weekLoading || state.weekOffset <= WEEK_OFFSET_MIN;
  document.getElementById("weekNext").disabled = state.weekLoading || state.weekOffset >= 0;
}

function renderChart(week) {
  const body = document.getElementById("weekChartBody");
  const target = state.targetMinutes;
  const maxBar = week.bars.reduce((m, b) => Math.max(m, b.minutes), 0);
  const scaleMax = (Math.max(target, maxBar) || 1) * 1.08; // headroom so bars never hit the top

  const barColor = (b) => b.isWeekend ? "#1d2442" : (b.minutes <= 0 ? "#242840" : (b.minutes >= target ? "#54dcb7" : "#e08a5b"));
  const bars = week.bars.map((b) => {
    const pct = b.minutes <= 0 ? 2 : Math.max(4, Math.round((b.minutes / scaleMax) * 100));
    return `<div class="rounded-t-sm" style="width:24px;height:${pct}%;background:${barColor(b)}" title="${b.label} ${fmtDur(b.minutes)}"></div>`;
  }).join("");
  const labels = week.bars.map((b) =>
    `<span style="width:24px;text-align:center;font-size:10px;color:${b.isWeekend ? "#5a5f78" : "#a3a9cf"}">${b.label}</span>`
  ).join("");
  const targetPct = Math.min(96, Math.round((target / scaleMax) * 100));

  body.innerHTML =
    `<div class="relative" style="height:128px">` +
      `<div class="absolute left-0 right-0 border-t border-dashed" style="bottom:${targetPct}%;border-color:#404667">` +
        `<span style="position:absolute;right:0;top:-15px;font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:#404667">target</span>` +
      `</div>` +
      `<div class="absolute inset-0 flex items-end justify-between">${bars}</div>` +
    `</div>` +
    `<div class="flex justify-between mt-2">${labels}</div>`;

  document.getElementById("weekStats").textContent =
    `Avg ${fmtDur(week.avg)} · Best ${fmtDur(week.best)} · Low ${fmtDur(week.low)}`;
}

async function loadChart() {
  state.weekLoading = true;
  setWeekNavState();
  document.getElementById("weekLoading").classList.remove("hidden");
  const today = dhakaDate(new Date());
  const anchor = shift(today, state.weekOffset * 7);
  const wr = weekRange(anchor, state.weekStart);
  document.getElementById("weekChart").querySelector("h2").textContent =
    state.weekOffset === 0 ? "This week" : `Week of ${fmtDate(wr.from)}`;
  try {
    const sessions = await fetchSessions(wr.from, wr.to);
    const week = weekBars(wr.from, sessions, state.weekendDays);
    renderChart(week);
  } catch {
    /* unauthorized handled by toast */
  } finally {
    state.weekLoading = false;
    document.getElementById("weekLoading").classList.add("hidden");
    setWeekNavState();
  }
}

function wireWeekNav() {
  document.getElementById("weekPrev").addEventListener("click", () => {
    if (state.weekLoading || state.weekOffset <= WEEK_OFFSET_MIN) return;
    state.weekOffset -= 1;
    loadChart();
  });
  document.getElementById("weekNext").addEventListener("click", () => {
    if (state.weekLoading || state.weekOffset >= 0) return;
    state.weekOffset += 1;
    loadChart();
  });
}

function renderTestBadge() {
  document.getElementById("testBadge").classList.toggle("hidden", !state.testMode);
}

function renderStaleBanner() {
  const banner = document.getElementById("staleBanner");
  if (state.staleOpen && state.staleOpen.work_date) {
    document.getElementById("staleText").textContent =
      `You didn't sign out on ${fmtDate(state.staleOpen.work_date)} — you can fix it later.`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

async function loadStatus() {
  state.loading = true; renderButton();
  let data;
  try {
    data = await (await api("/status")).json();
  } finally {
    // On failure, fall back to the last known state so the button never
    // stays stuck on the spinner.
    state.loading = false;
    renderButton();
  }
  state.status = data.status; state.open = data.open;
  state.staleOpen = data.staleOpen || null; state.testMode = !!data.testMode;
  renderButton(); renderTestBadge(); renderStaleBanner(); renderHeadline(data.last30);
  loadStreak();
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
  document.getElementById("rangeSummary").innerHTML =
    `<span class="text-on-surface-variant">${fmtDate(range.from)} → ${fmtDate(range.to)} · ${data.summary.days} days</span>` +
    `<span class="block mt-1 text-on-surface">Avg <span class="text-clay font-semibold">${fmtDur(data.summary.avgMinutes)}</span> · Total <span class="text-clay font-semibold">${fmtDur(data.summary.totalMinutes)}</span></span>`;
  // Filter-driven Daily Avg (weekend-excluded); duration in clay.
  const avg = dailyAvg(data.sessions, state.weekendDays);
  document.getElementById("rangeDailyAvg").innerHTML =
    `Daily Avg <span class="text-clay font-semibold">${fmtDur(avg.avgMinutes)}</span> · ${avg.days} workdays`;

  // Cache the full range and show its first page. /history returns newest-first.
  state.daySessions = data.sessions;
  state.dayPage = 0;
  renderDayList();
}

function renderDayList() {
  const { items, page, pageCount, total, hasPrev, hasNext } =
    paginate(state.daySessions, state.dayPage, DAY_PAGE_SIZE);
  state.dayPage = page;

  const ul = document.getElementById("dayList");
  ul.innerHTML = "";
  for (const s of items) {
    const li = document.createElement("li");
    li.className = "flex items-center justify-between py-4 border-b border-outline/40 last:border-0";
    const open = s.duration_minutes == null;
    const under = !open && s.duration_minutes < state.targetMinutes;
    const durColor = open ? "#a3a9cf" : under ? "#e08a5b" : "#e1e4ff";
    const durText = open ? "open" : fmtDur(s.duration_minutes);
    const times = `${s.checkin_local}${s.checkout_local ? " → " + s.checkout_local : ""}`;
    // Edit only for completed rows (reuses the manual/backfill flow, which
    // replaces the day); delete works on any row.
    const editBtn = s.checkout_local
      ? `<button class="row-action" data-act="edit" data-id="${s.id}" aria-label="Edit entry"><span class="material-symbols-outlined" style="font-size:19px">edit</span></button>`
      : "";
    li.innerHTML =
      `<div class="flex flex-col gap-0.5 min-w-0">` +
        `<span class="text-on-surface font-medium">${fmtShortDate(s.work_date)}</span>` +
        `<span class="text-xs text-on-surface-variant tabular-nums">${times}</span>` +
      `</div>` +
      `<div class="flex items-center gap-2 shrink-0">` +
        `<span class="font-headline-md tabular-nums mr-1" style="font-size:18px;color:${durColor}">${durText}</span>` +
        editBtn +
        `<button class="row-action" data-act="delete" data-id="${s.id}" aria-label="Delete entry"><span class="material-symbols-outlined" style="font-size:19px">delete</span></button>` +
      `</div>`;
    ul.appendChild(li);
  }

  // Pager only appears once there is more than one page.
  const pager = document.getElementById("dayPager");
  pager.classList.toggle("hidden", total <= DAY_PAGE_SIZE);
  document.getElementById("dayPageLabel").textContent = `Page ${page + 1} of ${pageCount}`;
  document.getElementById("dayPrev").disabled = !hasPrev;
  document.getElementById("dayNext").disabled = !hasNext;
}

async function toggle() {
  const btn = document.getElementById("toggle");
  btn.disabled = true;
  try {
    const path = state.status === "in" ? "/checkout" : "/checkin";
    const res = await api(path, { method: "POST" });
    if (!res.ok) { const e = await res.json().catch(() => ({})); toast(e.detail || e.error || "Failed"); }
    await loadStatus(); await loadHistory();
  } catch (e) {
    toast("Network/Slack error");
  } finally {
    btn.disabled = false;
  }
}

// Hold-to-confirm: a quick tap does nothing; only a full ~HOLD_MS press fires toggle().
function wireHoldGesture() {
  const btn = document.getElementById("toggle");
  let raf = null, completeTimer = null, startedAt = 0, fired = false;

  function paint() {
    const pct = Math.min(100, ((Date.now() - startedAt) / HOLD_MS) * 100);
    btn.style.setProperty("--hold", pct.toFixed(1));
    if (pct < 100) raf = requestAnimationFrame(paint);
  }
  function cancel() {
    if (raf) cancelAnimationFrame(raf), (raf = null);
    if (completeTimer) clearTimeout(completeTimer), (completeTimer = null);
    btn.classList.remove("holding");
    btn.style.setProperty("--hold", "0");
  }
  function start(e) {
    if (btn.dataset.actionable !== "true" || btn.disabled) return;
    e.preventDefault();
    fired = false;
    startedAt = Date.now();
    btn.classList.add("holding");
    raf = requestAnimationFrame(paint);
    completeTimer = setTimeout(() => {
      fired = true;
      cancel();
      toggle();
    }, HOLD_MS);
  }

  btn.addEventListener("pointerdown", start);
  btn.addEventListener("pointerup", cancel);
  btn.addEventListener("pointerleave", cancel);
  btn.addEventListener("pointercancel", cancel);
  // Suppress the synthetic click so a release never counts as an action.
  btn.addEventListener("click", (e) => { e.preventDefault(); e.stopImmediatePropagation(); });
}

async function resetToday() {
  if (!confirm("Reset today? This deletes today's check-in rows from the database (no Slack message).")) return;
  try {
    const res = await api("/reset-today", { method: "POST" });
    if (!res.ok) { const e = await res.json().catch(() => ({})); toast(e.detail || e.error || "Reset failed"); return; }
    const data = await res.json().catch(() => ({}));
    toast(`Reset today (${data.deleted ?? 0} removed)`);
    await loadStatus(); await loadHistory();
  } catch {
    toast("Reset failed");
  }
}

const MANUAL_ERRORS = {
  invalid_range: "Sign-out is before sign-in",
  not_checked_in: "No open sign-in on that day",
  already_checked_in: "That day already has an open sign-in",
  invalid_date: "Pick a date within the last 30 days",
  invalid_time: "Enter a valid time",
  missing_time: "Enter a valid time",
};

// Adjust an "HH:MM" input by ±1 minute, wrapping minutes and carrying the hour (00↔23).
function stepTime(input, delta) {
  const [h, m] = (input.value || "00:00").split(":").map(Number);
  let total = (h * 60 + m + delta + 1440) % 1440;
  const nh = Math.floor(total / 60), nm = total % 60;
  input.value = `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

function manualMode() {
  const r = document.querySelector('input[name="manualMode"]:checked');
  return r ? r.value : "fullday";
}

function syncManualFields() {
  const mode = manualMode();
  const needCheckin = mode === "checkin" || mode === "fullday";
  const needCheckout = mode === "checkout" || mode === "fullday";
  document.getElementById("manualCheckinRow").classList.toggle("hidden", !needCheckin);
  document.getElementById("manualCheckoutRow").classList.toggle("hidden", !needCheckout);
}

function openManual() {
  const today = dhakaDate(new Date());
  const dateInput = document.getElementById("manualDate");
  dateInput.min = shift(today, -30);
  dateInput.max = today;
  dateInput.value = today;
  document.getElementById("manualCheckinTime").value = "09:00";
  document.getElementById("manualCheckoutTime").value = "18:00";
  document.querySelector('input[name="manualMode"][value="fullday"]').checked = true;
  document.querySelector("#manualDialog h2").textContent = "Manual entry";
  syncManualFields();
  document.getElementById("manualDialog").showModal();
}

// Edit a history row by reusing the manual/backfill dialog, pre-filled from the
// session. Saving replaces that day's record (source becomes 'manual').
function openEditManual(s) {
  const today = dhakaDate(new Date());
  const dateInput = document.getElementById("manualDate");
  dateInput.min = shift(today, -30);
  dateInput.max = today;
  dateInput.value = s.work_date;
  const mode = s.checkout_local ? "fullday" : "checkin";
  document.querySelector(`input[name="manualMode"][value="${mode}"]`).checked = true;
  document.getElementById("manualCheckinTime").value = to24(s.checkin_local) || "09:00";
  document.getElementById("manualCheckoutTime").value = to24(s.checkout_local) || "18:00";
  document.querySelector("#manualDialog h2").textContent = "Edit entry";
  syncManualFields();
  document.getElementById("manualDialog").showModal();
}

async function deleteRow(s) {
  const when = `${fmtShortDate(s.work_date)} · ${s.checkin_local}${s.checkout_local ? " → " + s.checkout_local : ""}`;
  if (!confirm(`Delete this entry?\n\n${when}\n\nRemoves it from this app only (no Slack message).`)) return;
  try {
    const res = await api("/delete", { method: "POST", body: JSON.stringify({ id: s.id }) });
    if (!res.ok) { const e = await res.json().catch(() => ({})); toast(e.error || "Delete failed"); return; }
    toast("Deleted");
    await loadStatus(); await loadHistory();
    await loadSummaryCards(); await loadChart();
  } catch {
    toast("Delete failed");
  }
}

// Edit/Delete buttons on each history row (event-delegated).
function wireDayActions() {
  document.getElementById("dayList").addEventListener("click", (e) => {
    const btn = e.target.closest(".row-action");
    if (!btn) return;
    const s = state.daySessions.find((x) => x.id === Number(btn.dataset.id));
    if (!s) return;
    if (btn.dataset.act === "edit") openEditManual(s);
    else if (btn.dataset.act === "delete") deleteRow(s);
  });
}

async function submitManual() {
  const mode = manualMode();
  const date = document.getElementById("manualDate").value;
  const body = { mode, date };
  if (mode === "checkin" || mode === "fullday") body.checkinTime = document.getElementById("manualCheckinTime").value;
  if (mode === "checkout" || mode === "fullday") body.checkoutTime = document.getElementById("manualCheckoutTime").value;
  if (!date) { toast("Pick a date within the last 30 days"); return; }
  if ((body.checkinTime !== undefined && !body.checkinTime) || (body.checkoutTime !== undefined && !body.checkoutTime)) {
    toast("Enter a valid time"); return;
  }
  try {
    const res = await api("/manual", { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      toast(MANUAL_ERRORS[e.error] || "Could not save");
      return;
    }
    toast("Saved");
    await loadStatus(); await loadHistory();
    await loadSummaryCards(); await loadChart();
    document.getElementById("manualDialog").close();
  } catch {
    toast("Could not save");
  }
}

function wireManual() {
  document.getElementById("manualEntryBtn").addEventListener("click", () => {
    document.getElementById("settingsDialog").close();
    openManual();
  });
  document.querySelectorAll('input[name="manualMode"]').forEach((r) =>
    r.addEventListener("change", syncManualFields));
  document.querySelectorAll("#manualDialog .step-btn").forEach((b) =>
    b.addEventListener("click", () => stepTime(document.getElementById(b.dataset.target), Number(b.dataset.step))));
  document.getElementById("manualCancel").addEventListener("click", () =>
    document.getElementById("manualDialog").close());
  document.getElementById("manualSave").addEventListener("click", () => submitManual());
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

function wireDayPager() {
  document.getElementById("dayPrev").addEventListener("click", () => {
    if (state.dayPage <= 0) return;
    state.dayPage -= 1; renderDayList();
  });
  document.getElementById("dayNext").addEventListener("click", () => {
    state.dayPage += 1; renderDayList(); // renderDayList clamps to the last page
  });
}

// Bottom nav: scroll shortcuts + open settings.
function wireNav() {
  const tabs = document.querySelectorAll(".nav-tab");
  tabs.forEach((tab) => tab.addEventListener("click", () => {
    const nav = tab.dataset.nav;
    if (nav === "settings") { openSettings(); return; }
    tabs.forEach((t) => t.classList.toggle("active", t === tab));
    if (nav === "top") { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const el = document.getElementById(nav === "historyTop" ? "filters" : nav);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

async function openSettings() {
  document.getElementById("passcodeInput").value = accessKey();
  if (accessKey()) {
    try {
      const s = await (await api("/settings")).json();
      document.getElementById("checkinTpl").value = s.checkin_template;
      document.getElementById("checkoutTpl").value = s.checkout_template;
      document.getElementById("broadcastSignout").checked = s.broadcast_signout === "true";
      const tm = parseInt(s.target_minutes, 10);
      document.getElementById("targetHours").value = (Number.isFinite(tm) ? tm : 480) / 60;
      const weekend = parseWeekend(s.weekend_days);
      document.querySelectorAll(".weekend-day").forEach((cb) => {
        cb.checked = weekend.includes(Number(cb.value));
      });
      document.getElementById("weekStart").value = String(parseInt(s.week_start, 10) || 0);
    } catch {}
  }
  document.getElementById("settingsDialog").showModal();
}

function wireSettings() {
  document.getElementById("settingsBtn").addEventListener("click", openSettings);
  document.getElementById("resetTodayBtn").addEventListener("click", resetToday);
  document.getElementById("settingsForm").addEventListener("submit", async (e) => {
    if (e.submitter && e.submitter.value === "save") {
      localStorage.setItem(KEY_STORE, document.getElementById("passcodeInput").value.trim());
      const hours = parseFloat(document.getElementById("targetHours").value);
      const targetMinutes = Number.isFinite(hours) ? String(Math.round(hours * 60)) : "480";
      const weekendDays = [...document.querySelectorAll(".weekend-day:checked")]
        .map((cb) => cb.value).join(",");
      const weekStart = document.getElementById("weekStart").value;
      try {
        await api("/settings", { method: "PUT", body: JSON.stringify({
          checkin_template: document.getElementById("checkinTpl").value,
          checkout_template: document.getElementById("checkoutTpl").value,
          broadcast_signout: document.getElementById("broadcastSignout").checked ? "true" : "false",
          target_minutes: targetMinutes,
          weekend_days: weekendDays,
          week_start: weekStart,
        })});
        toast("Saved");
        await loadSchedule();
        await loadStatus(); await loadHistory();
        await loadSummaryCards(); await loadChart();
      } catch {}
    }
  });
}

async function init() {
  wireHoldGesture();
  document.getElementById("staleDismiss").addEventListener("click", () => {
    document.getElementById("staleBanner").classList.add("hidden");
  });
  wireFilters(); wireSettings(); wireManual(); wireWeekNav(); wireDayPager(); wireNav(); wireDayActions();
  if (!accessKey()) { state.loading = false; renderButton(); openSettings(); return; }
  try {
    await loadSchedule();
    await loadStatus(); await loadHistory();
    await loadSummaryCards(); await loadChart();
  }
  catch { /* unauthorized handled by toast */ }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

init();
