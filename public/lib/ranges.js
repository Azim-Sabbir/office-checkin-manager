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
