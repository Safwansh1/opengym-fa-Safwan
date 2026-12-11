-- The account view's goal weight, shown beside the current weight. Additive only:
-- existing profiles read back as NULL (no goal set).
ALTER TABLE profiles ADD COLUMN target_weight_kg REAL;
