DROP INDEX IF EXISTS idx_one_open;
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_per_day ON sessions(work_date) WHERE status='open';
ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'auto';
