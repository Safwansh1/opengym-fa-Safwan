-- A calendar app cannot send the session cookie, so the feed under
-- /health-hub/api/calendar/feed.ics is read through a token of its own. The plan it serves is a
-- snapshot of the few fields the .ics writer needs (routines, week, dayPlan, trainWindow, schedule,
-- calendar), refreshed by the app whenever the Tagesablauf screen loads or the plan changes.
CREATE TABLE IF NOT EXISTS calendar_feeds (
  uid TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS calendar_feeds_token ON calendar_feeds(token);
