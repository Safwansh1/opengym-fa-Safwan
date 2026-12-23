-- Stay Fit medication form: what kind of medication an entry is (supplement,
-- standard, important, one-off/illness). Existing rows stay '' (standard).
ALTER TABLE medications ADD COLUMN kind TEXT NOT NULL DEFAULT '';
