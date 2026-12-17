-- The phone widgets' switches: which of the three home-screen widgets are on,
-- whether the training heatmap shows the week (7) or the month (30), and the two
-- optional extra health tiles (weight, stress). One row per account, written
-- from Konto -> Handy-Widgets and mirrored to the browser's localStorage.
CREATE TABLE IF NOT EXISTS widget_settings (
  uid TEXT PRIMARY KEY,
  trainings INTEGER NOT NULL DEFAULT 1,
  stayfit INTEGER NOT NULL DEFAULT 1,
  health INTEGER NOT NULL DEFAULT 1,
  range TEXT NOT NULL DEFAULT 'week',
  extra_weight INTEGER NOT NULL DEFAULT 0,
  extra_stress INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
