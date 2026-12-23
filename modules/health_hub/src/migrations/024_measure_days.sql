-- Configurable required measure days (Mon=0 .. Sun=6 as a JSON array) for the
-- blood-pressure and weight week check strips. NULL means every day.
ALTER TABLE profiles ADD COLUMN bp_days TEXT;
ALTER TABLE profiles ADD COLUMN weight_days TEXT;
