-- The chronicle form (Krankentagebuch): the kind of illness in its own column
-- (symptoms stays the tag list), the pain score 1-10 and how many days the
-- entry spans. Existing rows keep kind '' (shown from symptoms), pain NULL
-- (no badge) and one day.
ALTER TABLE illness_days ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE illness_days ADD COLUMN pain INTEGER;
ALTER TABLE illness_days ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 1;
