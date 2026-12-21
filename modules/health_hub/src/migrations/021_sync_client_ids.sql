-- Phase 4 two-way sync: the phone pushes its local meals/medications/illness days
-- up with stable client ids (stayfit-local.js). client_id + updated_at give the
-- upsert its identity and last-write-wins stamp; deleted_at soft-deletes so a
-- tombstone pushed twice (or an older copy pushed after the delete) cannot
-- resurrect or duplicate a row. Existing meals gain updated_at = created_at.
ALTER TABLE meals ADD COLUMN client_id TEXT;
ALTER TABLE meals ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE meals ADD COLUMN deleted_at TEXT;
UPDATE meals SET updated_at = created_at WHERE updated_at = '';
CREATE UNIQUE INDEX IF NOT EXISTS meals_client ON meals (uid, client_id)
  WHERE client_id IS NOT NULL;

ALTER TABLE medications ADD COLUMN client_id TEXT;
ALTER TABLE medications ADD COLUMN deleted_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS medications_client ON medications (uid, client_id)
  WHERE client_id IS NOT NULL;

ALTER TABLE illness_days ADD COLUMN client_id TEXT;
ALTER TABLE illness_days ADD COLUMN deleted_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS illness_days_client ON illness_days (uid, client_id)
  WHERE client_id IS NOT NULL;
