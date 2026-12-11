-- Drive files are re-read when their content changes. md5_checksum (from the Drive API)
-- plus modified_at identify the current version of a remote file; samples.file_id ties
-- each sample to the source_files row that produced it, so a changed file replaces
-- its own samples instead of adding to them.
ALTER TABLE source_files ADD COLUMN md5_checksum TEXT;
ALTER TABLE samples ADD COLUMN file_id INTEGER;

CREATE INDEX IF NOT EXISTS source_files_remote ON source_files (source_id, remote_id);
CREATE INDEX IF NOT EXISTS samples_file ON samples (uid, source, file_id);
