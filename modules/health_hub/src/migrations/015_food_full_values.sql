-- The rest of the BLS 4.0 row and the supermarket product values: saturated fat, sugar and
-- salt per 100 g/ml. A hand-made or CSV food may leave them empty (the CSV format names only
-- the headline values), so these columns are nullable, unlike fibre. Meal lines keep the three
-- values they showed, so a logged package portion stays complete in the diary.
ALTER TABLE foods ADD COLUMN saturated_100 REAL;
ALTER TABLE foods ADD COLUMN sugar_100 REAL;
ALTER TABLE foods ADD COLUMN salt_100 REAL;
ALTER TABLE meal_items ADD COLUMN saturated_g REAL NOT NULL DEFAULT 0;
ALTER TABLE meal_items ADD COLUMN sugar_g REAL NOT NULL DEFAULT 0;
ALTER TABLE meal_items ADD COLUMN salt_g REAL NOT NULL DEFAULT 0;
