-- Health Hub, schema 1. Every table is keyed by uid so a second profile on the same server can
-- never see or overwrite another one's health data. Units are canonical in the column names:
-- metres, seconds, kilograms, millilitres, Celsius, minutes of sleep.

CREATE TABLE IF NOT EXISTS profiles (
  uid TEXT PRIMARY KEY,
  sex TEXT,
  birth_year INTEGER,
  height_cm REAL,
  focus TEXT NOT NULL DEFAULT 'maintain',
  target_rate_kg_week REAL,
  protein_g_per_kg REAL,
  tdee_override REAL,
  tz TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS samples (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  metric TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  day TEXT NOT NULL,
  value REAL,
  value2 REAL,
  value3 REAL,
  unit TEXT,
  source TEXT NOT NULL,
  external_id TEXT,
  raw_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (uid, metric, start_at, end_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS samples_external
  ON samples (uid, source, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS samples_day ON samples (uid, day, metric);
CREATE INDEX IF NOT EXISTS samples_metric ON samples (uid, metric, start_at);

CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  external_id TEXT NOT NULL,
  activity TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT,
  duration_s INTEGER,
  distance_m REAL,
  calories REAL,
  avg_hr INTEGER,
  max_hr INTEGER,
  pace_s_per_km REAL,
  cadence REAL,
  elevation_gain_m REAL,
  file_format TEXT,
  source TEXT NOT NULL,
  raw_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (uid, external_id)
);

CREATE INDEX IF NOT EXISTS workouts_start ON workouts (uid, start_at);

CREATE TABLE IF NOT EXISTS workout_samples (
  workout_id INTEGER NOT NULL,
  t TEXT,
  hr INTEGER,
  pace REAL,
  elevation REAL,
  lat REAL,
  lon REAL,
  cadence INTEGER
);

CREATE INDEX IF NOT EXISTS workout_samples_workout ON workout_samples (workout_id);

CREATE TABLE IF NOT EXISTS daily_metrics (
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  steps INTEGER,
  distance_m REAL,
  active_kcal REAL,
  sleep_min INTEGER,
  sleep_deep INTEGER,
  sleep_rem INTEGER,
  sleep_light INTEGER,
  sleep_awake INTEGER,
  resting_hr INTEGER,
  hr_avg INTEGER,
  spo2_avg REAL,
  respiration REAL,
  skin_temp_c REAL,
  weight_kg REAL,
  bp_sys INTEGER,
  bp_dia INTEGER,
  glucose REAL,
  stress_avg INTEGER,
  water_ml REAL,
  kcal_in REAL,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (uid, day)
);

CREATE TABLE IF NOT EXISTS targets (
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  bmr REAL,
  activity_kcal REAL,
  tdee REAL,
  intake_kcal REAL,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  deficit_kcal REAL,
  weight_kg REAL,
  model_json TEXT,
  computed_at TEXT NOT NULL,
  PRIMARY KEY (uid, day)
);

CREATE TABLE IF NOT EXISTS recovery (
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  score INTEGER,
  sleep_score INTEGER,
  rhr_score INTEGER,
  temp_score INTEGER,
  load_score INTEGER,
  components_json TEXT,
  computed_at TEXT NOT NULL,
  PRIMARY KEY (uid, day)
);

CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  config_json TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_sync_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_files (
  id INTEGER PRIMARY KEY,
  source_id INTEGER,
  remote_id TEXT,
  name TEXT NOT NULL,
  path TEXT,
  ext TEXT,
  size INTEGER,
  sha256 TEXT NOT NULL,
  modified_at TEXT,
  status TEXT NOT NULL,
  error TEXT,
  preview TEXT,
  first_seen_at TEXT NOT NULL,
  imported_at TEXT,
  UNIQUE (source_id, sha256)
);

CREATE INDEX IF NOT EXISTS source_files_recent ON source_files (first_seen_at);

CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  trigger TEXT,
  status TEXT NOT NULL,
  files_seen INTEGER NOT NULL DEFAULT 0,
  files_new INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
