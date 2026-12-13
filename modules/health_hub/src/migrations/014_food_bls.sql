-- BLS 4.0 basics for custom and imported foods: the category, fibre per 100 g/ml and the
-- standard portion ("1 mittelgroßer Apfel" = 150 g) that the ingredient builder offers as a
-- one-tap chip. `source` separates a hand-made food from a CSV import so a re-import refreshes
-- the row instead of duplicating it. Meal lines carry their fibre too, so a logged builder meal
-- keeps the value it showed.
ALTER TABLE foods ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE foods ADD COLUMN fiber_100 REAL NOT NULL DEFAULT 0;
ALTER TABLE foods ADD COLUMN example_grams REAL;
ALTER TABLE foods ADD COLUMN example_label TEXT NOT NULL DEFAULT '';
ALTER TABLE foods ADD COLUMN source TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE meal_items ADD COLUMN fiber_g REAL NOT NULL DEFAULT 0;
