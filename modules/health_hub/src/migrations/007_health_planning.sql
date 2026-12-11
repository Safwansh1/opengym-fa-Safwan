-- Health planning: personal tasks & goals, illness diary, doctor reports.
-- Task time slots are derived in the UI from rhythm plus time window; this
-- table stores the task itself, health_task_checks stores the ticked slots.
ALTER TABLE profiles ADD COLUMN steps_goal_daily INTEGER;
ALTER TABLE profiles ADD COLUMN steps_goal_monthly INTEGER;
ALTER TABLE profiles ADD COLUMN training_minutes_goal INTEGER;
ALTER TABLE profiles ADD COLUMN water_goal_ml INTEGER;
ALTER TABLE profiles ADD COLUMN calories_goal_kcal INTEGER;
ALTER TABLE profiles ADD COLUMN standing_hours_goal INTEGER;

CREATE TABLE IF NOT EXISTS health_tasks (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  rhythm TEXT NOT NULL DEFAULT 'daily',
  per_day INTEGER NOT NULL DEFAULT 1,
  weekdays TEXT NOT NULL DEFAULT '[]',
  per_month INTEGER NOT NULL DEFAULT 1,
  start_time TEXT NOT NULL DEFAULT '08:00',
  end_time TEXT NOT NULL DEFAULT '22:00',
  interval_hours INTEGER NOT NULL DEFAULT 0,
  amount REAL,
  unit TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS health_tasks_uid ON health_tasks (uid, id);

CREATE TABLE IF NOT EXISTS health_task_checks (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  task_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  slot TEXT NOT NULL,
  done_at TEXT NOT NULL,
  UNIQUE (uid, task_id, day, slot)
);
CREATE INDEX IF NOT EXISTS health_task_checks_day ON health_task_checks (uid, day);

CREATE TABLE IF NOT EXISTS illness_days (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  symptoms TEXT NOT NULL DEFAULT '[]',
  cause TEXT NOT NULL DEFAULT '',
  meds TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (uid, day)
);
CREATE INDEX IF NOT EXISTS illness_days_uid ON illness_days (uid, day);

CREATE TABLE IF NOT EXISTS doctor_reports (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  doctor TEXT NOT NULL,
  specialty TEXT NOT NULL DEFAULT '',
  findings TEXT NOT NULL DEFAULT '',
  recommendation TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS doctor_reports_uid ON doctor_reports (uid, day);
