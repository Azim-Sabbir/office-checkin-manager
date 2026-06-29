export interface SessionRow {
  work_date: string;
  duration_minutes: number | null;
}

export function summarize(sessions: SessionRow[]): { days: number; totalMinutes: number; avgMinutes: number } {
  const closed = sessions.filter((s) => s.duration_minutes != null);
  const days = new Set(closed.map((s) => s.work_date)).size;
  const totalMinutes = closed.reduce((sum, s) => sum + (s.duration_minutes ?? 0), 0);
  const avgMinutes = days === 0 ? 0 : Math.round(totalMinutes / days);
  return { days, totalMinutes, avgMinutes };
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}
