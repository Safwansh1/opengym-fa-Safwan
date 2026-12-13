-- Free-text allergies and exclusions ("Keine Haselnüsse", "Kein Lamm") beside the fixed
-- chips. Stored per account and applied to every recipe and meal suggestion.
ALTER TABLE profiles ADD COLUMN nutrition_custom_exclusions TEXT NOT NULL DEFAULT '[]';
