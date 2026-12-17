// Shared tables every platform module can use. Platform-specific tables live in each module's migrate().
export function migrateCore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      platform TEXT NOT NULL,
      id TEXT NOT NULL,
      source TEXT,
      title TEXT NOT NULL,
      developer TEXT,
      genre TEXT,
      released TEXT,
      url TEXT,
      icon TEXT,
      extra_json TEXT DEFAULT '{}',
      first_seen TEXT,
      updated_at TEXT,
      PRIMARY KEY (platform, id)
    );

    -- One value per game x source x metric x day: the history that wipe-and-reload tables lose.
    CREATE TABLE IF NOT EXISTS game_metrics (
      platform TEXT NOT NULL,
      game_id TEXT NOT NULL,
      source TEXT NOT NULL,
      metric TEXT NOT NULL,
      value REAL,
      kind TEXT NOT NULL DEFAULT 'exact',  -- exact | estimate | rank | band
      day TEXT NOT NULL,
      PRIMARY KEY (platform, game_id, source, metric, day)
    );
    CREATE INDEX IF NOT EXISTS game_metrics_by_metric ON game_metrics (platform, metric, day);

    CREATE TABLE IF NOT EXISTS source_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      source TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ms INTEGER,
      ok INTEGER NOT NULL,
      count INTEGER DEFAULT 0,
      error TEXT
    );
  `);
}
