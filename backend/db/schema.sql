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

CREATE TABLE IF NOT EXISTS trainer_puzzles (
  id TEXT PRIMARY KEY,
  exercise TEXT NOT NULL,
  max_ply INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  start_fen TEXT NOT NULL,
  moves_san JSONB NOT NULL,
  solution_uci TEXT NOT NULL,
  solution_san TEXT NOT NULL,
  side_to_move TEXT NOT NULL,
  themes JSONB NOT NULL,
  piece_count INTEGER NOT NULL DEFAULT 32,
  explanation TEXT,
  source TEXT NOT NULL DEFAULT 'lichess-rewound',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ASYNC IF NOT EXISTS idx_trainer_puzzles_exercise_rating
  ON trainer_puzzles (exercise, max_ply, rating);

CREATE TABLE IF NOT EXISTS trainer_progress (
  user_id TEXT NOT NULL,
  exercise TEXT NOT NULL,
  active_tier INTEGER NOT NULL DEFAULT 1,
  unlocked_tier INTEGER NOT NULL DEFAULT 1,
  current_streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, exercise)
);

CREATE TABLE IF NOT EXISTS trainer_tier_progress (
  user_id TEXT NOT NULL,
  exercise TEXT NOT NULL,
  tier INTEGER NOT NULL,
  rating INTEGER NOT NULL DEFAULT 1000,
  peak_rating INTEGER NOT NULL DEFAULT 1000,
  attempts INTEGER NOT NULL DEFAULT 0,
  solved INTEGER NOT NULL DEFAULT 0,
  clean_solved INTEGER NOT NULL DEFAULT 0,
  total_elapsed_ms BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, exercise, tier)
);

CREATE TABLE IF NOT EXISTS trainer_attempts (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  exercise TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  tier INTEGER NOT NULL,
  ply_depth INTEGER NOT NULL,
  solved BOOLEAN NOT NULL,
  used_hint BOOLEAN NOT NULL DEFAULT FALSE,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  rating_before INTEGER,
  rating_after INTEGER,
  played_uci TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX ASYNC IF NOT EXISTS idx_trainer_attempts_user
  ON trainer_attempts (user_id, exercise, created_at);
