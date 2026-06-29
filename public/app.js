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
    if (!res.ok) { const e = await res.json().catch(() => ({})); toast(e.detail || e.error || "Failed"); }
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
  if (accessKey()) {
    try {
      const s = await (await api("/settings")).json();
      document.getElementById("checkinTpl").value = s.checkin_template;
      document.getElementById("checkoutTpl").value = s.checkout_template;
    } catch {}
  }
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
