-- Text-only D1: binary media lives in R2. Rebuild the two blob tables so
-- `bytes` can stay empty (NULL) for R2-backed rows while existing D1-stored
-- rows keep working.
CREATE TABLE video_thumbs_new (
  video_id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes BLOB,
  object_key TEXT
);
INSERT INTO video_thumbs_new (video_id, content_type, bytes, object_key)
  SELECT video_id, content_type, bytes, NULL FROM video_thumbs;
DROP TABLE video_thumbs;
ALTER TABLE video_thumbs_new RENAME TO video_thumbs;

CREATE TABLE post_images_new (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes BLOB,
  created_at INTEGER NOT NULL,
  object_key TEXT
);
INSERT INTO post_images_new (id, content_type, bytes, created_at, object_key)
  SELECT id, content_type, bytes, created_at, NULL FROM post_images;
DROP TABLE post_images;
ALTER TABLE post_images_new RENAME TO post_images;
