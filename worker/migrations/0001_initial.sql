CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_expiry ON sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  dataset_count INTEGER NOT NULL DEFAULT 0,
  run_count INTEGER NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS datasets (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  origin TEXT NOT NULL,
  owner TEXT NOT NULL,
  frequency_days INTEGER NOT NULL,
  key_column TEXT NOT NULL,
  columns_json TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  latest_score REAL,
  latest_run_at INTEGER,
  run_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id, user_id),
  UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS datasets_user_name ON datasets(user_id, name);

CREATE TABLE IF NOT EXISTS import_runs (
  id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  row_count INTEGER NOT NULL,
  score REAL NOT NULL,
  error_count INTEGER NOT NULL,
  PRIMARY KEY (id, user_id),
  FOREIGN KEY (dataset_id, user_id) REFERENCES datasets(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS import_runs_dataset_date ON import_runs(user_id, dataset_id, imported_at DESC);
