import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { collectCounts, collectMeta } from './core/list.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// APPPULSE_DATA_DIR lets tests run against a throwaway copy instead of the live DB
export const DATA_DIR = process.env.APPPULSE_DATA_DIR || path.join(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'apppulse.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA cache_size = -64000;
  PRAGMA temp_store = MEMORY;
  PRAGMA busy_timeout = 10000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    name TEXT,
    picture TEXT,
    allowed INTEGER DEFAULT 1,
    admin INTEGER DEFAULT 0,
    owner INTEGER DEFAULT 0,
    invited INTEGER DEFAULT 0,
    first_login TEXT,
    last_login TEXT,
    share_token TEXT
  );

  CREATE TABLE IF NOT EXISTS playlists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'game',
    name TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS favorites (
    user_email TEXT NOT NULL,
    store TEXT NOT NULL,
    app_id TEXT NOT NULL,
    playlist_id INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_email, store, app_id)
  );

  CREATE TABLE IF NOT EXISTS sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    options_json TEXT,
    result_json TEXT,
    errors INTEGER DEFAULT 0,
    error TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    device TEXT NOT NULL,
    ip TEXT,
    country TEXT,
    accounts_json TEXT DEFAULT '[]',
    first_visit TEXT,
    last_seen TEXT,
    hits INTEGER DEFAULT 1,
    last_page TEXT,
    user_agent TEXT
  );

  CREATE TABLE IF NOT EXISTS telegram_chats (
    id TEXT PRIMARY KEY,
    name TEXT,
    username TEXT,
    admin INTEGER DEFAULT 0,
    owner INTEGER DEFAULT 0,
    pending INTEGER DEFAULT 0,
    last_seen TEXT
  );

  CREATE TABLE IF NOT EXISTS telegram_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    username TEXT,
    name TEXT,
    query TEXT,
    result TEXT
  );
`);

export const parseJson = (str, fallback = null) => {
  if (!str) return fallback;
  try { return JSON.parse(str); } catch { return fallback; }
};

export const COUNTRIES = ['us', 'gb', 'jp', 'kr', 'cn', 'de', 'fr', 'ca', 'au', 'br', 'in', 'id', 'vn', 'th', 'mx', 'tr', 'ph', 'tw', 'ru', 'es', 'it'];

export function getSetting(key, fallback) {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key);
  return row ? parseJson(row.value_json, fallback) : fallback;
}

export function setSetting(key, val) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(key, JSON.stringify(val));
}

export function getMeta(syncState) {
  const today = new Date().toLocaleDateString('en-CA');
  const lastSync = db.prepare('SELECT started_at, finished_at, error FROM sync_runs ORDER BY id DESC LIMIT 1').get() ?? null;
  const countryDays = Object.fromEntries(COUNTRIES.map(c => [c, today]));
  const { counts: extraCounts, games: extraGames } = collectCounts();
  // Platform modules add their own fields (store counts, categories…) and their share of the game total.
  const meta = collectMeta();

  return {
    latestDay: today,
    countries: COUNTRIES,
    countryDays,
    ...meta.fields,
    extraCounts,
    totalGames: meta.games + extraGames,
    lastSync,
    sync: syncState,
  };
}

export function getMe(userEmail, clientId = 'local-demo') {
  if (!userEmail) {
    return { clientId, role: 'user', user: null, favorites: [], playlists: [] };
  }
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(userEmail);
  if (!u) return { clientId, role: 'user', user: null, favorites: [], playlists: [] };
  const favorites = db.prepare('SELECT store, app_id FROM favorites WHERE user_email = ?').all(userEmail).map(f => `${f.store}:${f.app_id}`);
  const playlists = db.prepare('SELECT id, name, kind FROM playlists WHERE user_email = ? ORDER BY sort_order, id').all(userEmail);
  return {
    clientId,
    role: u.owner ? 'owner' : u.admin ? 'admin' : 'user',
    user: { email: u.email, name: u.name, picture: u.picture },
    favorites,
    playlists,
  };
}

export function ensureShareToken(email, renew = false) {
  const row = db.prepare('SELECT share_token FROM users WHERE email = ?').get(email);
  if (row?.share_token && !renew) return row.share_token;
  const token = crypto.randomBytes(12).toString('base64url');
  db.prepare('UPDATE users SET share_token = ? WHERE email = ?').run(token, email);
  return token;
}

/**
 * Fills a game's store versions (a mini game's listings, a Steam or web game's mobiles) with the figures the store tabs
 * show: lifetime downloads, daily downloads and the latest month, from the app's own row when it is tracked, so they are
 * as fresh as the store tabs'. An untracked one keeps what it was saved with.
 */
export function withAppFigures(listings) {
  if (!Array.isArray(listings) || !listings.length) return [];
  const get = db.prepare(`SELECT title, developer, icon, url, released, installs, installs_text, downloads_exact,
    downloads_lifetime, downloads_daily, downloads_month, revenue_month FROM apps WHERE store = ? AND id = ?`);
  return listings.map(l => {
    const a = get.get(l.store, String(l.id));
    if (!a) return l;
    return {
      ...l,
      title: l.title || a.title,
      developer: l.developer || a.developer || '',
      icon: l.icon || a.icon || '',
      url: l.url || a.url || '',
      released: a.released || l.released || null,
      tracked: true,
      installs_total: a.downloads_exact ?? a.downloads_lifetime ?? a.installs ?? l.installs_total ?? null,
      installs_text: a.installs_text ?? l.installs_text ?? null,
      downloads_daily: a.downloads_daily ?? l.downloads_daily ?? null,
      daily_method: a.downloads_daily != null ? null : (l.daily_method ?? null),
      revenue_month: Math.max(l.revenue_month ?? 0, a.revenue_month ?? 0),
      downloads_month: Math.max(l.downloads_month ?? 0, a.downloads_month ?? 0),
    };
  });
}
