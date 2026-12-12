-- The AI health & statistics analysis: the anonymised payload the model saw, its answer and
-- the plan derived from it, so a report stays under Statistik → Health. Plus the sleep goal the
-- plan can set, which the health report compares against.
ALTER TABLE profiles ADD COLUMN sleep_goal_min INTEGER;

CREATE TABLE IF NOT EXISTS ai_reports (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'health',
  title TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  analysis TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '[]',
  applied TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_reports_uid ON ai_reports (uid, id);
