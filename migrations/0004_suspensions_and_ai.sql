-- Temporary account suspensions, AI roles/metadata and Arinx AI artifacts.
ALTER TABLE users ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN suspended_until INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ai_artifacts (
  video_id TEXT PRIMARY KEY,
  html TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT 'kilo-auto/free',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_artifacts_created ON ai_artifacts(created_at);
