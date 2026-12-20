-- Medication chronicle (Step 3): what is taken, when and for how long, kept beside the
-- illness diary (007). Free-text dose/schedule on purpose (8:00, morgens, bei Bedarf);
-- frequency is the coarse rhythm. start_day/end_day '' means open-ended. This table is
-- Health-Hub-only data: it never enters the core document or any AI payload by default.
CREATE TABLE IF NOT EXISTS medications (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  dose TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT 'daily',
  start_day TEXT NOT NULL DEFAULT '',
  end_day TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS medications_uid ON medications (uid, active);
