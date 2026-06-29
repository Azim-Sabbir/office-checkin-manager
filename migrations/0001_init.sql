CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_date TEXT NOT NULL,
  checkin_at TEXT NOT NULL,
  checkin_local TEXT NOT NULL,
  slack_ts TEXT NOT NULL,
  checkout_at TEXT,
  checkout_local TEXT,
  duration_minutes INTEGER,
  status TEXT NOT NULL DEFAULT 'open'
);
CREATE INDEX IF NOT EXISTS idx_sessions_work_date ON sessions(work_date);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
