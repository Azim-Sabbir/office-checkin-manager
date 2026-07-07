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

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 3000);
}

let timer = null;
// Label lives in its own span so the hold-ring overlay isn't clobbered by textContent.
function setBtnLabel(btn, text) {
  let label = btn.querySelector(".btn-label");
  if (!label) {
    btn.textContent = "";
    const ring = document.createElement("span");
    ring.className = "hold-ring";
    label = document.createElement("span");
    label.className = "btn-label";
    btn.append(ring, label);
  }
  label.textContent = text;
}

function renderButton() {
  const btn = document.getElementById("toggle");
  const line = document.getElementById("statusLine");
  const hint = document.getElementById("holdHint");
  btn.classList.remove("in", "done", "holding", "loading");
  btn.style.removeProperty("--hold");
  clearInterval(timer);

  if (state.loading) {
    btn.classList.add("loading");
    btn.disabled = true;
    btn.dataset.actionable = "false";
    hint.classList.add("hidden");
    setBtnLabel(btn, "");
    line.textContent = "Checking today…";
    return;
  }

  if (state.status === "in") {
    btn.classList.add("in");
    btn.disabled = false;
    btn.dataset.actionable = "true";
    hint.classList.remove("hidden");
    const since = new Date(state.open.checkin_at);
    const tick = () => {
      const mins = Math.max(0, Math.round((Date.now() - since.getTime()) / 60000));
      setBtnLabel(btn, `SIGN OUT\n${fmtDur(mins)}`);
    };
    tick(); timer = setInterval(tick, 30000);
    line.textContent = `In since ${state.open.checkin_local}`;
  } else if (state.status === "done") {
    btn.classList.add("done");
    btn.disabled = true;
    btn.dataset.actionable = "false";
    hint.classList.add("hidden");
    setBtnLabel(btn, "Signed out for today ✓");
    line.textContent = "See you tomorrow";
  } else {
    btn.disabled = false;
    btn.dataset.actionable = "true";
    hint.classList.remove("hidden");
    setBtnLabel(btn, "SIGN IN");
    line.textContent = "Ready to start the day";
  }
}

function renderHeadline(last30) {
  document.getElementById("headlineStats").textContent =
    `Avg ${fmtDur(last30.avgMinutes)} · ${last30.days} days · ${fmtDur(last30.totalMinutes)} total`;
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
    document.getElementById("monthTotal").textContent = fmtDur(totalMinutes(monthSessions));
    document.getElementById("weekTotal").textContent = fmtDur(totalMinutes(weekSessions));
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

  const cols = week.bars.map((b) => {
    let cls;
    if (b.isWeekend) cls = "weekend";
    else if (b.minutes <= 0) cls = "empty";
    else cls = b.minutes >= target ? "good" : "bad";
    // workday-zero -> faint sliver; otherwise scale to the plot
    const pct = b.minutes <= 0 ? (b.isWeekend ? 2 : 3) : Math.max(4, Math.round((b.minutes / scaleMax) * 100));
    return `<div class="chart-col"><div class="chart-bar ${cls}" style="height:${pct}%" title="${b.label} ${fmtDur(b.minutes)}"></div></div>`;
  }).join("");

  const targetPct = Math.min(99, Math.round((target / scaleMax) * 100));
  const labels = week.bars
    .map((b) => `<span class="${b.isWeekend ? "is-weekend" : ""}">${b.label}</span>`)
    .join("");

  body.innerHTML =
    `<div class="chart-plot">` +
      `<div class="chart-target" style="bottom:${targetPct}%"></div>` +
      cols +
    `</div>` +
    `<div class="chart-axis">${labels}</div>`;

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
    `${fmtDate(range.from)} → ${fmtDate(range.to)} · ${data.summary.days} days · Avg ${fmtDur(data.summary.avgMinutes)} · Total ${fmtDur(data.summary.totalMinutes)}`;
  // Filter-driven Daily Avg: weekend-excluded, colored vs target.
  const avg = dailyAvg(data.sessions, state.weekendDays);
  const avgEl = document.getElementById("rangeDailyAvg");
  const cls = avg.avgMinutes >= state.targetMinutes ? "avg-good" : "avg-bad";
  avgEl.innerHTML = `Daily Avg <span class="${cls}">${fmtDur(avg.avgMinutes)}</span> · ${avg.days} workdays`;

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
    const right = s.duration_minutes != null ? fmtDur(s.duration_minutes) : "open";
    const mark = s.source === "manual" ? ` <span class="manual-mark" title="Manual entry">✎</span>` : "";
    li.innerHTML = `<span>${fmtDate(s.work_date)} · ${s.checkin_local}${s.checkout_local ? " → " + s.checkout_local : ""}${mark}</span><span class="dur">${right}</span>`;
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
  syncManualFields();
  document.getElementById("manualDialog").showModal();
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
  wireFilters(); wireSettings(); wireManual(); wireWeekNav(); wireDayPager();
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
