-- Stay Fit: nutrition targets, the food catalogue (built-ins live in JS, this table holds what
-- the account adds), the meal log with its individual ingredients, recipes, shopping lists,
-- meal-photo proofs and the server-side AI settings. Everything is scoped by uid. Amounts are
-- canonical: grams (or millilitres for drinks) and kilocalories.

ALTER TABLE profiles ADD COLUMN nutrition_kcal_target REAL;
ALTER TABLE profiles ADD COLUMN nutrition_protein_target_g REAL;
ALTER TABLE profiles ADD COLUMN nutrition_strict_mode INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN nutrition_photo_proof INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN nutrition_exclusions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE profiles ADD COLUMN nutrition_preferred_proteins TEXT NOT NULL DEFAULT '[]';

-- The AI provider settings. The key never leaves the server except masked; the browser only
-- ever sees whether one is stored.
CREATE TABLE IF NOT EXISTS ai_settings (
  uid TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'gemini',
  model TEXT NOT NULL DEFAULT '',
  api_key TEXT NOT NULL DEFAULT '',
  base_url TEXT NOT NULL DEFAULT '',
  goal_mode TEXT NOT NULL DEFAULT 'recomposition',
  updated_at TEXT NOT NULL
);

-- Custom foods. Built-in foods are code (nutrition/data.js) so the catalogue ships with the
-- module; a custom row can still be searched and used by the ingredient builder.
CREATE TABLE IF NOT EXISTS foods (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  basis TEXT NOT NULL DEFAULT 'g',
  kcal_100 REAL NOT NULL,
  protein_100 REAL NOT NULL DEFAULT 0,
  carbs_100 REAL NOT NULL DEFAULT 0,
  fat_100 REAL NOT NULL DEFAULT 0,
  grams_per_piece REAL,
  piece_label TEXT NOT NULL DEFAULT 'Stück',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS foods_uid ON foods (uid, name);

CREATE TABLE IF NOT EXISTS meals (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  slot TEXT NOT NULL DEFAULT 'snack',
  name TEXT NOT NULL,
  kcal REAL NOT NULL DEFAULT 0,
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  photo_file TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS meals_day ON meals (uid, day, slot);

CREATE TABLE IF NOT EXISTS meal_items (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  meal_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'g',
  grams REAL NOT NULL DEFAULT 0,
  kcal REAL NOT NULL DEFAULT 0,
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS meal_items_meal ON meal_items (meal_id);

-- Recipes imported into the log (built-in recipes also come from code). The ingredients are
-- JSON [{ foodId, name, qty, unit, kcal100, ... }] so a recipe keeps working even when a custom
-- food is later deleted.
CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  goals TEXT NOT NULL DEFAULT '[]',
  contains TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  servings INTEGER NOT NULL DEFAULT 2,
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  time_min INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recipes_uid ON recipes (uid, title);

CREATE TABLE IF NOT EXISTS shopping_items (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  week_start TEXT NOT NULL,
  day TEXT,
  name TEXT NOT NULL,
  amount REAL,
  unit TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS shopping_week ON shopping_items (uid, week_start, day);

CREATE TABLE IF NOT EXISTS photo_proofs (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  filename TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (uid, day)
);

CREATE TABLE IF NOT EXISTS coach_runs (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  request TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ok',
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS coach_runs_uid ON coach_runs (uid, id);
