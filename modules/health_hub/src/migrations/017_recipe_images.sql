-- Recipe photos and where a recipe came from. image_url is the dish photo an
-- import (Ernaehrungs-Docs/TK, a recipe API, an Open Food Facts style payload or
-- the AI program) carried; step photos live in the steps JSON as { title, desc,
-- img } per step. `source` records the importer for the sync diagnosis line.
ALTER TABLE recipes ADD COLUMN image_url TEXT;
ALTER TABLE recipes ADD COLUMN source TEXT NOT NULL DEFAULT 'import';
