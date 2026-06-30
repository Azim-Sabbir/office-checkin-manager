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
