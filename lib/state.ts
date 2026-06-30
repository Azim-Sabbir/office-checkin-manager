export interface OpenLike { work_date: string }

export function deriveStatus(opts: {
  open: OpenLike | null;
  today: string;
  hasClosedToday: boolean;
  testMode: boolean;
}): { state: "in" | "out" | "done"; todayOpen: boolean; staleOpen: boolean } {
  const { open, today, hasClosedToday, testMode } = opts;
  const todayOpen = !!open && open.work_date === today;
  const staleOpen = !!open && open.work_date !== today;
  let state: "in" | "out" | "done";
  if (todayOpen) state = "in";
  else if (hasClosedToday && !testMode) state = "done";
  else state = "out";
  return { state, todayOpen, staleOpen };
}

export function canCheckIn(opts: {
  open: OpenLike | null;
  today: string;
  hasClosedToday: boolean;
  testMode: boolean;
}): { allowed: boolean; reason?: "already_checked_in" | "already_done_today"; abandonStale?: boolean } {
  const { open, today, hasClosedToday, testMode } = opts;
  if (open && open.work_date === today) return { allowed: false, reason: "already_checked_in" };
  if (open && open.work_date !== today) return { allowed: true, abandonStale: true };
  if (hasClosedToday && !testMode) return { allowed: false, reason: "already_done_today" };
  return { allowed: true };
}
