-- Breathing studio media: uploaded background tracks and voice packs, plus the
-- profile display name shown in the account view. Audio bytes live on disk under
-- DATA_DIR/media/breathing/; these tables hold only the metadata.
ALTER TABLE profiles ADD COLUMN display_name TEXT;

CREATE TABLE IF NOT EXISTS breathing_tracks (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS breathing_tracks_uid ON breathing_tracks (uid, id);

CREATE TABLE IF NOT EXISTS breathing_voice_packs (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS breathing_voice_packs_uid ON breathing_voice_packs (uid, id);

CREATE TABLE IF NOT EXISTS breathing_voice_clips (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL,
  pack_id INTEGER NOT NULL,
  phase TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (pack_id, phase)
);

CREATE INDEX IF NOT EXISTS breathing_voice_clips_pack ON breathing_voice_clips (pack_id);
CREATE INDEX IF NOT EXISTS breathing_voice_clips_uid ON breathing_voice_clips (uid, id);
