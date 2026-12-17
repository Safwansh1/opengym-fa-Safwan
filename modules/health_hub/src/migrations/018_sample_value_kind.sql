-- Whether a summed sample is a whole-day total ('total', e.g. a Huawei daily
-- summary row) or one interval of the day ('delta', e.g. an hourly block). The
-- daily rebuild never adds the two together: a day that carries both counts the
-- higher of the daily total and the summed intervals once. That is the fix for
-- the doubled step counts (about 9,000 shown for a real 5,000-step day).
ALTER TABLE samples ADD COLUMN value_kind TEXT;
