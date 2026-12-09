-- Explicit creator choices; existing videos keep their current placement.
ALTER TABLE videos ADD COLUMN is_short INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN is_live INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS post_images (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
