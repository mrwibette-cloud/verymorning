CREATE TABLE IF NOT EXISTS book_covers (
  book_title TEXT PRIMARY KEY NOT NULL,
  cover_data_url TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
