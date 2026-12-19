CREATE TABLE IF NOT EXISTS members (
  name TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO members (name) VALUES
  ('나나'),
  ('보리별'),
  ('봄봄'),
  ('솜사탕'),
  ('위벳'),
  ('책갈피'),
  ('풀꽃');

CREATE TABLE IF NOT EXISTS reading_records (
  member_name TEXT NOT NULL,
  book_title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  started_on TEXT,
  finished_on TEXT,
  current_page INTEGER NOT NULL DEFAULT 0 CHECK (current_page >= 0),
  total_pages INTEGER NOT NULL DEFAULT 0 CHECK (total_pages >= 0),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  chapter_progress_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (member_name, book_title),
  FOREIGN KEY (member_name) REFERENCES members(name) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS reading_records_public_book_idx
  ON reading_records (is_public, book_title);

CREATE INDEX IF NOT EXISTS reading_records_member_updated_idx
  ON reading_records (member_name, updated_at DESC);
