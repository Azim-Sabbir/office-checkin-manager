const DHAKA_OFFSET_MIN = 6 * 60; // UTC+6, no DST

export function dhakaParts(date: Date): { date: string; hour: number; minute: number } {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MIN * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes() };
}

export function workDate(date: Date): string {
  return dhakaParts(date).date;
}

export function formatTime12(hour: number, minute: number): string {
  const ampm = hour < 12 ? "am" : "pm";
  let h = hour % 12;
  if (h === 0) h = 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`;
}

export function localTime(date: Date): string {
  const p = dhakaParts(date);
  return formatTime12(p.hour, p.minute);
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) + deltaDays * 86_400_000);
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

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
