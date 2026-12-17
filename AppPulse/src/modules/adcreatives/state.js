// Per-source cursors (which publishers were read and when) in ads_state: small JSON values keyed by source id.
export function getState(db, key) {
  const r = db.prepare('SELECT value FROM ads_state WHERE key = ?').get(key);
  try { return r ? JSON.parse(r.value) : {}; } catch { return {}; }
}

export function setState(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO ads_state (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
}
