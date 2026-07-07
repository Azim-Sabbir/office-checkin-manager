export interface Session {
  id: number;
  work_date: string;
  checkin_at: string;
  checkin_local: string;
  slack_ts: string;
  checkout_at: string | null;
  checkout_local: string | null;
  duration_minutes: number | null;
  status: "open" | "closed" | "abandoned";
  source: string;
}

export async function getOpenSession(db: D1Database): Promise<Session | null> {
  return await db
    .prepare(`SELECT * FROM sessions WHERE status='open' ORDER BY id DESC LIMIT 1`)
    .first<Session>();
}

export async function getOpenSessionOn(db: D1Database, workDate: string): Promise<Session | null> {
  return await db
    .prepare(`SELECT * FROM sessions WHERE work_date=? AND status='open' ORDER BY id DESC LIMIT 1`)
    .bind(workDate)
    .first<Session>();
}

export async function createSession(
  db: D1Database,
  s: { work_date: string; checkin_at: string; checkin_local: string; slack_ts: string; source?: string }
): Promise<Session> {
  const row = await db
    .prepare(
      `INSERT INTO sessions (work_date, checkin_at, checkin_local, slack_ts, status, source)
       VALUES (?, ?, ?, ?, 'open', ?) RETURNING *`
    )
    .bind(s.work_date, s.checkin_at, s.checkin_local, s.slack_ts, s.source ?? "auto")
    .first<Session>();
  return row!;
}

export async function insertCompletedSession(
  db: D1Database,
  s: {
    work_date: string;
    checkin_at: string;
    checkin_local: string;
    slack_ts: string;
    checkout_at: string;
    checkout_local: string;
    duration_minutes: number;
    source: string;
  }
): Promise<Session> {
  const row = await db
    .prepare(
      `INSERT INTO sessions (work_date, checkin_at, checkin_local, slack_ts, checkout_at, checkout_local, duration_minutes, status, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'closed', ?) RETURNING *`
    )
    .bind(
      s.work_date,
      s.checkin_at,
      s.checkin_local,
      s.slack_ts,
      s.checkout_at,
      s.checkout_local,
      s.duration_minutes,
      s.source
    )
    .first<Session>();
  return row!;
}

export async function closeSession(
  db: D1Database,
  id: number,
  c: { checkout_at: string; checkout_local: string; duration_minutes: number }
): Promise<Session> {
  const row = await db
    .prepare(
      `UPDATE sessions SET checkout_at=?, checkout_local=?, duration_minutes=?, status='closed'
       WHERE id=? RETURNING *`
    )
    .bind(c.checkout_at, c.checkout_local, c.duration_minutes, id)
    .first<Session>();
  if (!row) throw new Error("closeSession: session not found");
  return row;
}

export async function getSessionsInRange(db: D1Database, from: string, to: string): Promise<Session[]> {
  const res = await db
    .prepare(`SELECT * FROM sessions WHERE work_date >= ? AND work_date <= ? ORDER BY work_date DESC, id DESC`)
    .bind(from, to)
    .all<Session>();
  return res.results ?? [];
}

export async function hasClosedSessionOn(db: D1Database, workDate: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 FROM sessions WHERE work_date=? AND status='closed' LIMIT 1`)
    .bind(workDate)
    .first();
  return !!row;
}

export async function abandonSession(db: D1Database, id: number): Promise<void> {
  await db.prepare(`UPDATE sessions SET status='abandoned' WHERE id=?`).bind(id).run();
}

export async function deleteSessionsOn(db: D1Database, workDate: string): Promise<number> {
  const res = await db.prepare(`DELETE FROM sessions WHERE work_date=?`).bind(workDate).run();
  return res.meta.changes ?? 0;
}

export async function deleteSessionById(db: D1Database, id: number): Promise<number> {
  const res = await db.prepare(`DELETE FROM sessions WHERE id=?`).bind(id).run();
  return res.meta.changes ?? 0;
}
