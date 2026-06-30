CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open ON sessions(status) WHERE status='open';
