-- Shared schema for personal apps backend (Amazon Aurora DSQL)
-- Note: Aurora DSQL requires scalar NOT NULL primary keys and CREATE INDEX ASYNC.

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT,
  rest_days JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_backups (
  user_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, app_id)
);

CREATE TABLE IF NOT EXISTS workout_sessions (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  workout_key TEXT NOT NULL,
  workout_title TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL,
  local_date TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  running_sec INTEGER,
  reps INTEGER,
  distance_miles DOUBLE PRECISION,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX ASYNC IF NOT EXISTS idx_workout_sessions_user_date
  ON workout_sessions (user_id, local_date);

CREATE TABLE IF NOT EXISTS ai_insights (
  user_id TEXT NOT NULL,
  insight_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, insight_key)
);

CREATE TABLE IF NOT EXISTS weight_entries (
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  weight_lbs DOUBLE PRECISION NOT NULL,
  source TEXT NOT NULL DEFAULT 'health_connect',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, local_date)
);

CREATE TABLE IF NOT EXISTS feedback_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT,
  user_name TEXT,
  app_id TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  app_version TEXT,
  platform TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
