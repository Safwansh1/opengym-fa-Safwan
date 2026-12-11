-- The breathing animation design chosen in the account settings (sphere/lotus/rings/aurora).
ALTER TABLE profiles ADD COLUMN breath_design TEXT NOT NULL DEFAULT 'sphere';
