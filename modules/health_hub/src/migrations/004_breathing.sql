-- Guided breathing: the user's own exercises and the sessions they complete.
-- Presets (Bauchatmung, 4-7-8, ...) live in the UI; only custom exercises are stored.
-- Sessions keep a snapshot of the exercise name, so deleting an exercise never
-- rewrites the history of what was practised.
CREATE TABLE IF NOT EXISTS breathing_exercises (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  in_s REAL NOT NULL,
  hold_s REAL NOT NULL DEFAULT 0,
  out_s REAL NOT NULL,
  pause_s REAL NOT NULL DEFAULT 0,
  default_minutes INTEGER NOT NULL DEFAULT 3,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS breathing_exercises_uid ON breathing_exercises (uid, id);

CREATE TABLE IF NOT EXISTS breathing_sessions (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  exercise_name TEXT NOT NULL,
  duration_s INTEGER NOT NULL,
  breaths INTEGER NOT NULL,
  rate_per_min REAL,
  completed INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS breathing_sessions_uid ON breathing_sessions (uid, id);
