// Pure week/summary logic for the weekly chart and calendar totals.
// All date math is UTC; Dhaka dates are plain YYYY-MM-DD strings (calendar-only).

function parseDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fmt(ms) {
  const s = new Date(ms);
  return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, "0")}-${String(s.getUTCDate()).padStart(2, "0")}`;
}

// 0=Sun..6=Sat
export function weekday(dateStr) {
  return new Date(parseDate(dateStr)).getUTCDay();
}

export function weekStartDate(dateStr, weekStart) {
  const diff = (weekday(dateStr) - weekStart + 7) % 7;
  return fmt(parseDate(dateStr) - diff * 86400000);
}

export function weekRange(dateStr, weekStart) {
  const from = weekStartDate(dateStr, weekStart);
  return { from, to: fmt(parseDate(from) + 6 * 86400000) };
}

export function monthRange(dateStr) {
  const [y, m] = dateStr.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from, to: `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}` };
}

export function parseWeekend(str) {
  return String(str ?? "5,6")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map(Number)
    .filter((n) => !Number.isNaN(n));
}

export function isWeekend(dateStr, weekendDays) {
  return weekendDays.includes(weekday(dateStr));
}

// sessions: [{work_date, duration_minutes}]
export function totalMinutes(sessions) {
  return sessions
    .filter((s) => s.duration_minutes != null)
    .reduce((a, s) => a + s.duration_minutes, 0);
}

// Daily Avg: completed, weekend-excluded, distinct days
export function dailyAvg(sessions, weekendDays) {
  const byDay = new Map();
  for (const s of sessions) {
    if (s.duration_minutes == null || isWeekend(s.work_date, weekendDays)) continue;
    byDay.set(s.work_date, (byDay.get(s.work_date) || 0) + s.duration_minutes);
  }
  const days = byDay.size;
  const total = [...byDay.values()].reduce((a, b) => a + b, 0);
  return { days, totalMinutes: total, avgMinutes: days ? Math.round(total / days) : 0 };
}

const LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekBars(weekFrom, sessions, weekendDays) {
  const byDay = new Map();
  for (const s of sessions) {
    if (s.duration_minutes != null) byDay.set(s.work_date, (byDay.get(s.work_date) || 0) + s.duration_minutes);
  }
  const bars = [];
  for (let i = 0; i < 7; i++) {
    const date = fmt(parseDate(weekFrom) + i * 86400000);
    bars.push({
      date,
      weekday: weekday(date),
      label: LABELS[weekday(date)],
      minutes: byDay.get(date) || 0,
      isWeekend: isWeekend(date, weekendDays),
    });
  }
  const worked = bars.filter((b) => !b.isWeekend && b.minutes > 0).map((b) => b.minutes);
  const sum = worked.reduce((a, b) => a + b, 0);
  return {
    bars,
    avg: worked.length ? Math.round(sum / worked.length) : 0,
    best: worked.length ? Math.max(...worked) : 0,
    low: worked.length ? Math.min(...worked) : 0,
  };
}
