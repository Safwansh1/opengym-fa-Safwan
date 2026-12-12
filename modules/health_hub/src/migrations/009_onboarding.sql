-- The 5-step AI onboarding and its prognosis report. `data` is the wizard's answers as JSON,
-- `report` the computed prognosis (weight range, 14-day girth table, progression plan), kept
-- so Statistik can show it later. Applying the report writes the ordinary nutrition settings,
-- so Stay Fit reads one source of truth afterwards.
CREATE TABLE IF NOT EXISTS onboarding (
  uid TEXT PRIMARY KEY,
  step INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL DEFAULT '{}',
  figure_type TEXT,
  report TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
