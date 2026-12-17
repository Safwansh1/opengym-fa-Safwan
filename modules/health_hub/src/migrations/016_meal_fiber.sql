-- Fibre per meal. Builder meals already carried it on their ingredient lines
-- (meal_items.fiber_g, since 014); the meal row itself now keeps the total so the
-- day and period sums in Statistik do not have to re-walk the lines. The UPDATE
-- backfills logged builder meals; ready-total meals (photo, coach, recipe logged
-- with its own numbers) start at 0 until they are logged again with a fibre value.
ALTER TABLE meals ADD COLUMN fiber_g REAL NOT NULL DEFAULT 0;
UPDATE meals SET fiber_g = COALESCE((SELECT SUM(fiber_g) FROM meal_items WHERE meal_id = meals.id), 0);
