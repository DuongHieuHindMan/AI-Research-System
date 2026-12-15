import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'apppulse.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS apps (
    store TEXT NOT NULL,
    id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'game',
    title TEXT NOT NULL,
    developer TEXT NOT NULL,
    developer_id TEXT,
    publisher_country TEXT,
    genre TEXT,
    categories_json TEXT DEFAULT '[]',
    taxonomy_json TEXT DEFAULT '{}',
    tags_json TEXT DEFAULT '[]',
    icon TEXT,
    url TEXT,
    bundle_id TEXT,
    country TEXT DEFAULT 'us',
    released TEXT,
    beta TEXT,
    updated TEXT,
    version TEXT,
    score REAL,
    ratings INTEGER,
    ratings_per_day REAL,
    ratings_method TEXT,
    reviews INTEGER,
    price REAL DEFAULT 0,
    offers_iap INTEGER DEFAULT 1,
    iap_range TEXT,
    ad_supported INTEGER DEFAULT 1,
    content_rating TEXT,
    installs INTEGER,
    installs_text TEXT,
    downloads_exact INTEGER,
    downloads_lifetime INTEGER,
    downloads_daily INTEGER,
    downloads_month INTEGER DEFAULT 0,
    revenue_month INTEGER DEFAULT 0,
    revenue_lifetime INTEGER DEFAULT 0,
    free_rank INTEGER,
    free_other_rank INTEGER,
    free_other_category TEXT,
    monthly_json TEXT,
    detail_json TEXT,
    spy_json TEXT,
    admob_json TEXT,
    apk_json TEXT,
    sensortower_json TEXT,
    appmagic_json TEXT,
    enrich_json TEXT,
    meta_ads_json TEXT,
    apple_ads_json TEXT,
    countries_json TEXT DEFAULT '["us"]',
    fresh INTEGER DEFAULT 0,
    fresh_latest INTEGER DEFAULT 0,
    has_this_month INTEGER DEFAULT 1,
    signal_kind TEXT,
    signal_iaa INTEGER DEFAULT 0,
    signal_fresh INTEGER DEFAULT 0,
    wave_index INTEGER,
    is_local_cjk INTEGER DEFAULT 0,
    PRIMARY KEY (store, id)
  );

  CREATE TABLE IF NOT EXISTS pairs (
    gp_id TEXT NOT NULL,
    ios_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'paired',
    pair_group TEXT DEFAULT 'near',
    PRIMARY KEY (gp_id, ios_id)
  );

  CREATE TABLE IF NOT EXISTS waves (
    wave_index INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'game',
    words_json TEXT NOT NULL,
    developers INTEGER DEFAULT 0,
    downloads_month INTEGER DEFAULT 0,
    revenue_month INTEGER DEFAULT 0,
    PRIMARY KEY (wave_index, kind)
  );

  CREATE TABLE IF NOT EXISTS linked_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    members_json TEXT NOT NULL,
    accounts_json TEXT NOT NULL,
    games_json TEXT NOT NULL,
    revenue_month INTEGER DEFAULT 0,
    downloads_month INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS minigames (
    platform TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    name_en TEXT,
    publisher TEXT,
    genre TEXT,
    description TEXT,
    icon TEXT,
    first_seen TEXT,
    fresh INTEGER DEFAULT 0,
    rising INTEGER DEFAULT 0,
    ranks_json TEXT DEFAULT '[]',
    apk_json TEXT,
    listings_json TEXT DEFAULT '[]',
    lists_json TEXT DEFAULT '{}',
    ios_detail_json TEXT,
    PRIMARY KEY (platform, id)
  );

  CREATE TABLE IF NOT EXISTS minigame_unmatches (
    platform TEXT NOT NULL,
    mini_id TEXT NOT NULL,
    store TEXT NOT NULL,
    app_id TEXT NOT NULL,
    PRIMARY KEY (platform, mini_id, store, app_id)
  );

  CREATE TABLE IF NOT EXISTS steam_games (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    developer TEXT NOT NULL,
    list_type TEXT DEFAULT 'top',
    capsule TEXT,
    hero TEXT,
    released TEXT,
    price REAL DEFAULT 0,
    review_summary TEXT,
    review_tone TEXT DEFAULT 'positive',
    review_count INTEGER DEFAULT 0,
    tags_json TEXT DEFAULT '[]',
    ccu INTEGER DEFAULT 0,
    owners_est INTEGER DEFAULT 0,
    revenue_est INTEGER DEFAULT 0,
    mobiles_json TEXT DEFAULT '[]',
    ranks_json TEXT DEFAULT '[]',
    screenshots_json TEXT DEFAULT '[]',
    description TEXT
  );

  CREATE TABLE IF NOT EXISTS web_games (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    developer TEXT,
    genre TEXT,
    platform TEXT,
    thumbnail TEXT,
    play_url TEXT,
    store_url TEXT,
    released TEXT,
    rank INTEGER DEFAULT 999,
    tags_json TEXT DEFAULT '[]',
    screenshots_json TEXT DEFAULT '[]',
    description TEXT,
    mobiles_json TEXT DEFAULT '[]',
    synced_at TEXT
  );

  CREATE TABLE IF NOT EXISTS console_games (
    platform TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    publisher TEXT,
    genre TEXT,
    sub_platforms_json TEXT DEFAULT '[]',
    cover TEXT,
    hero TEXT,
    released TEXT,
    price REAL DEFAULT 0,
    base_price REAL DEFAULT 0,
    discount_pct INTEGER DEFAULT 0,
    currency TEXT DEFAULT 'USD',
    score REAL,
    ratings INTEGER,
    rank INTEGER DEFAULT 999,
    chart TEXT,
    store_url TEXT,
    tags_json TEXT DEFAULT '[]',
    screenshots_json TEXT DEFAULT '[]',
    description TEXT,
    synced_at TEXT,
    PRIMARY KEY (platform, id)
  );

  CREATE TABLE IF NOT EXISTS google_trends (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'google_trends',
    geo TEXT NOT NULL DEFAULT 'US',
    keyword TEXT NOT NULL,
    traffic TEXT,
    traffic_num INTEGER DEFAULT 0,
    is_gaming INTEGER DEFAULT 0,
    rank INTEGER DEFAULT 999,
    picture TEXT,
    news_title TEXT,
    news_url TEXT,
    news_source TEXT,
    published_at TEXT,
    synced_at TEXT
  );

  CREATE TABLE IF NOT EXISTS youtube_videos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    channel TEXT,
    category TEXT,
    views_text TEXT,
    views_num INTEGER DEFAULT 0,
    published_text TEXT,
    duration TEXT,
    thumbnail TEXT,
    url TEXT,
    synced_at TEXT
  );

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

  CREATE TABLE IF NOT EXISTS credit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'call',
    source TEXT,
    admin TEXT,
    subject TEXT,
    store TEXT,
    rows INTEGER,
    change INTEGER DEFAULT 0,
    balance INTEGER,
    status INTEGER,
    error TEXT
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

export const STORE_CATEGORIES = [
  { key: 'all', label: 'Tất cả game' },
  { key: 'GAME_PUZZLE', label: 'Puzzle' },
  { key: 'GAME_STRATEGY', label: 'Strategy' },
  { key: 'GAME_CASUAL', label: 'Casual' },
  { key: 'GAME_ACTION', label: 'Action' },
  { key: 'GAME_ROLE_PLAYING', label: 'RPG' },
  { key: 'GAME_SIMULATION', label: 'Simulation' },
  { key: 'GAME_ARCADE', label: 'Arcade' },
  { key: 'GAME_BOARD', label: 'Board & Party' },
  { key: 'GAME_ADVENTURE', label: 'Adventure' },
];

export const GAME_TAXONOMY = {
  meta: ['Casual', 'Hybrid-Casual', 'Midcore', 'Hardcore', 'Hyper-Casual'],
  art: ['2D Cartoon', '3D Stylized', '3D Realistic', 'Anime', 'Isometric', 'Pixel Art'],
  genres: [
    ['Puzzle', 'Match-3'],
    ['Puzzle', 'Merge'],
    ['Puzzle', 'Sort & Screw'],
    ['Puzzle', 'Block Puzzle'],
    ['Strategy', '4X Strategy'],
    ['Strategy', 'MOBA'],
    ['Strategy', 'Tower Defense'],
    ['Party Games', 'Board & Dice'],
    ['Party Games', 'Social Casino'],
    ['Shooter', 'Battle Royale'],
    ['Shooter', 'Tactical Shooter'],
    ['Action', 'Brawler'],
    ['Action', 'Sandbox'],
    ['RPG', 'Open World RPG'],
    ['RPG', 'Idle RPG'],
    ['Simulation', 'Farming & City'],
    ['Simulation', 'Tycoon'],
    ['Arcade', 'Endless Runner'],
  ],
};

export const COUNTRIES = ['us', 'gb', 'jp', 'kr', 'cn', 'de', 'fr', 'ca', 'au', 'br', 'in', 'id', 'vn', 'th', 'mx', 'tr', 'ph', 'tw', 'ru', 'es', 'it'];

export function getSetting(key, fallback) {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key);
  return row ? parseJson(row.value_json, fallback) : fallback;
}

export function setSetting(key, val) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(key, JSON.stringify(val));
}

export function rowToApp(r) {
  if (!r) return null;
  return {
    store: r.store,
    id: r.id,
    kind: r.kind,
    title: r.title,
    developer: r.developer,
    developer_id: r.developer_id,
    publisher_country: r.publisher_country,
    genre: r.genre,
    categories: parseJson(r.categories_json, []),
    taxonomy: parseJson(r.taxonomy_json, {}),
    tags: parseJson(r.tags_json, []),
    icon: r.icon,
    url: r.url,
    bundle_id: r.bundle_id ?? r.id,
    country: r.country ?? 'us',
    released: r.released,
    beta: r.beta,
    updated: r.updated,
    version: r.version,
    score: r.score,
    ratings: r.ratings,
    ratings_per_day: r.ratings_per_day,
    ratings_method: r.ratings_method,
    reviews: r.reviews,
    price: r.price,
    offers_iap: Boolean(r.offers_iap),
    iap_range: r.iap_range,
    ad_supported: Boolean(r.ad_supported),
    content_rating: r.content_rating,
    installs: r.installs,
    installs_text: r.installs_text,
    downloads_exact: r.downloads_exact,
    downloads_lifetime: r.downloads_lifetime,
    downloads_daily: r.downloads_daily,
    downloads_month: r.downloads_month,
    revenue_month: r.revenue_month,
    revenue_lifetime: r.revenue_lifetime,
    free_rank: r.free_rank,
    free_other_rank: r.free_other_rank,
    free_other_category: r.free_other_category,
    monthly: parseJson(r.monthly_json, null),
    detail: parseJson(r.detail_json, {}),
    spy: parseJson(r.spy_json, null),
    admob: parseJson(r.admob_json, null),
    apk: parseJson(r.apk_json, null),
    sensortower: parseJson(r.sensortower_json, null),
    appmagic: parseJson(r.appmagic_json, null),
    enrich: parseJson(r.enrich_json, null),
    metaAds: parseJson(r.meta_ads_json, null),
    appleAds: parseJson(r.apple_ads_json, null),
    countries: parseJson(r.countries_json, ['us']),
    fresh: Boolean(r.fresh),
    freshLatest: Boolean(r.fresh_latest),
    hasThisMonth: Boolean(r.has_this_month),
    signal_kind: r.signal_kind,
    signal_iaa: Boolean(r.signal_iaa),
    signal_fresh: Boolean(r.signal_fresh),
    wave_index: r.wave_index,
    is_local_cjk: Boolean(r.is_local_cjk),
  };
}

export function getPairedMaps() {
  const gpToIos = new Map();
  const iosToGp = new Map();
  for (const p of db.prepare("SELECT gp_id, ios_id FROM pairs WHERE status = 'paired'").all()) {
    gpToIos.set(p.gp_id, p.ios_id);
    iosToGp.set(p.ios_id, p.gp_id);
  }
  return { gpToIos, iosToGp };
}

export function getWaveMap(kind = 'game') {
  const map = new Map();
  for (const w of db.prepare('SELECT wave_index, words_json FROM waves WHERE kind = ?').all(kind)) {
    map.set(w.wave_index, { index: w.wave_index, words: parseJson(w.words_json, []) });
  }
  return map;
}

export function getMeta(syncState) {
  const today = new Date().toLocaleDateString('en-CA');
  const gameCounts = { gp: 0, ios: 0 };
  const appCounts = { gp: 0, ios: 0 };
  for (const r of db.prepare('SELECT kind, store, COUNT(*) AS n FROM apps GROUP BY kind, store').all()) {
    if (r.kind === 'app') appCounts[r.store] = r.n;
    else gameCounts[r.store] = r.n;
  }
  const appGenres = { gp: [], ios: [] };
  for (const r of db.prepare("SELECT DISTINCT store, genre FROM apps WHERE kind = 'app' AND genre IS NOT NULL ORDER BY genre").all()) {
    if (appGenres[r.store]) appGenres[r.store].push(r.genre);
  }
  const sigGame = db.prepare("SELECT COUNT(*) AS n FROM apps WHERE kind = 'game' AND signal_kind IS NOT NULL").get().n;
  const sigApp = db.prepare("SELECT COUNT(*) AS n FROM apps WHERE kind = 'app' AND signal_kind IS NOT NULL").get().n;
  const lastSync = db.prepare('SELECT started_at, finished_at, error FROM sync_runs ORDER BY id DESC LIMIT 1').get() ?? null;
  const countryDays = Object.fromEntries(COUNTRIES.map(c => [c, today]));
  const totalSpy = db.prepare('SELECT COUNT(*) AS n FROM apps WHERE spy_json IS NOT NULL').get().n;
  const extraCounts = {
    mini: db.prepare('SELECT COUNT(*) AS n FROM minigames').get().n,
    steam: db.prepare('SELECT COUNT(*) AS n FROM steam_games').get().n,
    web: db.prepare('SELECT COUNT(*) AS n FROM web_games').get().n,
    console: db.prepare('SELECT COUNT(*) AS n FROM console_games').get().n,
    trends: db.prepare('SELECT COUNT(*) AS n FROM google_trends').get().n,
    youtube: db.prepare('SELECT COUNT(*) AS n FROM youtube_videos').get().n,
  };
  const pairedMobileGames = db.prepare(`
    SELECT COUNT(*) AS n FROM pairs p
    JOIN apps g ON g.store = 'gp' AND g.id = p.gp_id AND g.kind = 'game'
    JOIN apps i ON i.store = 'ios' AND i.id = p.ios_id AND i.kind = 'game'
    WHERE p.status = 'paired'
  `).get().n;
  const uniqueMobileGames = Math.max(0, (gameCounts.gp ?? 0) + (gameCounts.ios ?? 0) - pairedMobileGames);
  const totalGames = uniqueMobileGames
    + extraCounts.mini + extraCounts.steam + extraCounts.web + extraCounts.console;

  return {
    latestDay: today,
    countries: COUNTRIES,
    countryDays,
    counts: gameCounts,
    appCounts,
    extraCounts,
    totalGames,
    categories: STORE_CATEGORIES,
    gameTaxonomy: GAME_TAXONOMY,
    appGenres,
    signals: { total: sigGame, apps: sigApp },
    spy: { apps: totalSpy, search: true },
    lastSync,
    sync: syncState,
  };
}

function matchesCategory(app, catTokens) {
  if (!catTokens.length) return true;
  const tax = app.taxonomy ?? {};
  const flatGenres = (tax.genres ?? []).flat();
  const metas = tax.meta ?? [];
  const arts = tax.art ?? [];
  const storeCats = app.categories ?? [];
  return catTokens.some(tok => {
    if (tok.startsWith('am:')) {
      const name = tok.slice(3).toLowerCase();
      return flatGenres.some(g => g.toLowerCase() === name) || (app.genre ?? '').toLowerCase() === name;
    }
    if (tok.startsWith('meta:')) {
      const name = tok.slice(5).toLowerCase();
      return metas.some(m => m.toLowerCase() === name);
    }
    if (tok.startsWith('art:')) {
      const name = tok.slice(4).toLowerCase();
      return arts.some(a => a.toLowerCase() === name);
    }
    return storeCats.includes(tok);
  });
}

const totalDownloads = a => a.downloads_exact ?? a.downloads_lifetime ?? a.installs ?? null;

function sortMetric(row, key) {
  const list = row.listings ?? [row];
  const pickMax = fn => {
    const vals = list.map(fn).filter(v => v != null && v !== '');
    if (!vals.length) return null;
    return vals.reduce((a, b) => (a > b ? a : b));
  };
  const pickMin = fn => {
    const vals = list.map(fn).filter(v => v != null && v !== '');
    if (!vals.length) return null;
    return vals.reduce((a, b) => (a < b ? a : b));
  };
  switch (key) {
    case 'title': return (row.title ?? '').toLowerCase();
    case 'beta': return pickMax(l => l.beta);
    case 'released': return pickMax(l => l.released);
    case 'installs': return pickMax(totalDownloads);
    case 'ipd':
    case 'daily': return pickMax(l => l.downloads_daily || null);
    case 'revenue':
    case 'revenue_month': return list.reduce((s, l) => s + (l.revenue_month ?? 0), 0) || null;
    case 'downloads':
    case 'downloads_month': return list.reduce((s, l) => s + (l.downloads_month ?? 0), 0) || null;
    case 'revenue_total': return list.reduce((s, l) => s + (l.revenue_lifetime ?? 0), 0) || null;
    case 'free': return pickMin(l => l.free_rank ?? l.free_other_rank);
    case 'score': return pickMax(l => l.score);
    case 'ratings': return pickMax(l => l.ratings);
    case 'rpd': return pickMax(l => l.ratings_per_day);
    case 'reviews': return pickMax(l => l.reviews);
    case 'updated': return pickMax(l => l.updated);
    case 'price': return pickMax(l => l.price);
    default: return list.reduce((s, l) => s + (l.revenue_month ?? 0), 0) || null;
  }
}

function sortRows(rows, sortKey, dir) {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortMetric(a, sortKey);
    const vb = sortMetric(b, sortKey);
    if (va == null || vb == null) return (va == null) - (vb == null);
    if (va < vb) return -sign;
    if (va > vb) return sign;
    return (a.title ?? '').localeCompare(b.title ?? '');
  });
}

function mergePairedRows(apps, waveMap) {
  const { gpToIos } = getPairedMaps();
  const byKey = new Map(apps.map(a => [`${a.store}:${a.id}`, a]));
  const used = new Set();
  const rows = [];

  for (const a of apps) {
    const key = `${a.store}:${a.id}`;
    if (used.has(key)) continue;
    let listings = [a];
    if (a.store === 'gp' && gpToIos.has(a.id)) {
      const sibling = byKey.get(`ios:${gpToIos.get(a.id)}`);
      if (sibling && !used.has(`ios:${sibling.id}`)) {
        listings = [a, sibling];
        used.add(`ios:${sibling.id}`);
      }
    } else if (a.store === 'ios') {
      // Check if its GP sibling is in apps and wasn't processed yet
      const pair = db.prepare("SELECT gp_id FROM pairs WHERE ios_id = ? AND status = 'paired'").get(a.id);
      if (pair && byKey.has(`gp:${pair.gp_id}`) && !used.has(`gp:${pair.gp_id}`)) {
        const gp = byKey.get(`gp:${pair.gp_id}`);
        listings = [gp, a];
        used.add(`gp:${gp.id}`);
      }
    }
    used.add(key);
    const lead = listings[0];
    const wave = lead.wave_index != null ? waveMap.get(lead.wave_index) ?? null : null;
    rows.push({
      ...lead,
      stores: listings.map(l => l.store),
      listings,
      kind: lead.signal_kind ?? listings.find(l => l.signal_kind)?.signal_kind ?? null,
      iaa: listings.some(l => l.signal_iaa),
      fresh: listings.some(l => l.fresh || l.signal_fresh),
      freshLatest: listings.some(l => l.freshLatest),
      wave,
    });
  }
  return rows;
}

function matchesExtraCategory(g, tokens) {
  if (!tokens.length) return true;
  const hay = [g.genre ?? '', ...(g.tags ?? [])].join(' ').toLowerCase();
  return tokens.some(tok => {
    const clean = tok.replace(/^(am|meta|art):/, '').replace(/^GAME_/, '').replace(/_/g, ' ').toLowerCase();
    return clean && hay.includes(clean);
  });
}

function listExtraPlatformGames() {
  const out = [];

  for (const r of db.prepare('SELECT * FROM minigames').all()) {
    const listings = parseJson(r.listings_json, []);
    const store = r.platform === 'dy' ? 'dy' : 'wx';
    const bestRev = listings.reduce((s, l) => s + (l.revenue_month ?? 0), 0) || null;
    const bestDl = listings.reduce((s, l) => s + (l.downloads_month ?? 0), 0) || null;
    const bestRel = listings.map(l => l.released).filter(Boolean).sort().pop() ?? r.first_seen ?? null;
    out.push({
      store,
      stores: [store],
      listings: null,
      id: r.id,
      href: `#mini=${r.platform}:${encodeURIComponent(r.id)}`,
      title: r.name,
      developer: r.name_en || r.publisher || (store === 'dy' ? 'Douyin Mini-game' : 'WeChat Mini-game'),
      icon: r.icon || '',
      genre: r.genre || 'Mini-game',
      tags: [],
      countries: ['cn'],
      beta: null,
      released: bestRel,
      updated: null,
      installs: null,
      installs_text: null,
      downloads_exact: null,
      downloads_lifetime: null,
      downloads_daily: null,
      downloads_month: bestDl,
      revenue_month: bestRev,
      revenue_lifetime: null,
      monthly: [],
      score: null,
      ratings: null,
      ratings_per_day: null,
      ratings_method: null,
      reviews: null,
      price: 0,
      offers_iap: null,
      iap_range: null,
      ad_supported: null,
      content_rating: null,
      free_rank: null,
      free_other_rank: null,
      free_other_category: null,
      fresh: Boolean(r.fresh),
      freshLatest: false,
      hasThisMonth: bestRev != null || bestDl != null,
    });
  }

  for (const r of db.prepare('SELECT * FROM steam_games').all()) {
    const tags = parseJson(r.tags_json, []);
    const ranks = parseJson(r.ranks_json, []);
    const countries = [...new Set(ranks.map(rk => (rk.country ?? '').toLowerCase()).filter(Boolean))];
    out.push({
      store: 'steam',
      stores: ['steam'],
      listings: null,
      id: r.id,
      href: `#steam=${encodeURIComponent(r.id)}`,
      title: r.title,
      developer: r.developer || 'Steam',
      icon: r.capsule || r.hero || '',
      genre: tags.slice(0, 2).join(' · ') || 'Steam',
      tags,
      countries,
      beta: null,
      released: r.released || null,
      updated: null,
      installs: r.owners_est || null,
      installs_text: null,
      downloads_exact: null,
      downloads_lifetime: r.owners_est || null,
      downloads_daily: null,
      downloads_month: null,
      revenue_month: null,
      revenue_lifetime: r.revenue_est || null,
      monthly: [],
      score: null,
      ratings: null,
      ratings_per_day: null,
      ratings_method: null,
      reviews: r.review_count || null,
      price: r.price ?? 0,
      offers_iap: null,
      iap_range: null,
      ad_supported: null,
      content_rating: null,
      free_rank: null,
      free_other_rank: null,
      free_other_category: null,
      fresh: false,
      freshLatest: false,
      hasThisMonth: false,
    });
  }

  for (const r of db.prepare('SELECT * FROM web_games').all()) {
    const tags = parseJson(r.tags_json, []);
    out.push({
      store: 'web',
      stores: ['web'],
      listings: null,
      id: r.id,
      href: `#web=${encodeURIComponent(r.id)}`,
      title: r.title,
      developer: r.developer || r.source || 'Web Game',
      icon: r.thumbnail || '',
      genre: r.genre || 'Web Game',
      tags,
      countries: [],
      beta: null,
      released: r.released || null,
      updated: null,
      installs: null,
      installs_text: null,
      downloads_exact: null,
      downloads_lifetime: null,
      downloads_daily: null,
      downloads_month: null,
      revenue_month: null,
      revenue_lifetime: null,
      monthly: [],
      score: null,
      ratings: null,
      ratings_per_day: null,
      ratings_method: null,
      reviews: null,
      price: 0,
      offers_iap: null,
      iap_range: null,
      ad_supported: null,
      content_rating: null,
      free_rank: null,
      free_other_rank: null,
      free_other_category: null,
      fresh: false,
      freshLatest: false,
      hasThisMonth: false,
    });
  }

  for (const r of db.prepare('SELECT * FROM console_games').all()) {
    const tags = parseJson(r.tags_json, []);
    const store = r.platform === 'ps' || r.platform === 'xbox' || r.platform === 'nintendo' ? r.platform : 'console';
    out.push({
      store,
      stores: [store],
      listings: null,
      id: r.id,
      href: `#console=${r.platform}:${encodeURIComponent(r.id)}`,
      title: r.title,
      developer: r.publisher || 'Console',
      icon: r.cover || r.hero || '',
      genre: r.genre || 'Console',
      tags,
      countries: [],
      beta: null,
      released: r.released || null,
      updated: null,
      installs: null,
      installs_text: null,
      downloads_exact: null,
      downloads_lifetime: null,
      downloads_daily: null,
      downloads_month: null,
      revenue_month: null,
      revenue_lifetime: null,
      monthly: [],
      score: r.score ?? null,
      ratings: r.ratings ?? null,
      ratings_per_day: null,
      ratings_method: null,
      reviews: null,
      price: r.price ?? 0,
      offers_iap: null,
      iap_range: null,
      ad_supported: null,
      content_rating: null,
      free_rank: null,
      free_other_rank: null,
      free_other_category: null,
      fresh: false,
      freshLatest: false,
      hasThisMonth: false,
    });
  }

  return out;
}

export function listApps(params, userEmail) {
  const view = params.get('view') ?? 'charts';
  const sharedToken = params.get('shared');
  const kind = params.get('kind') === 'app' ? 'app' : 'game';
  const store = params.get('store') ?? '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') ?? 'revenue';
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get('page_size')) || 100));
  const waveMap = getWaveMap(kind);

  // Favorites or Shared view
  if (view === 'favorites' || sharedToken) {
    let targetEmail = userEmail;
    let ownerName = null;
    if (sharedToken) {
      const owner = db.prepare('SELECT email, name FROM users WHERE share_token = ?').get(sharedToken);
      if (!owner) return { error: 'Link chia sẻ không tồn tại hoặc đã bị thu hồi.', status: 404 };
      targetEmail = owner.email;
      ownerName = owner.name || owner.email;
    }
    const rawPlaylists = db.prepare('SELECT id, name FROM playlists WHERE user_email = ? AND kind = ? ORDER BY sort_order, id').all(targetEmail, kind);
    const favRows = db.prepare('SELECT store, app_id, playlist_id FROM favorites WHERE user_email = ?').all(targetEmail);
    const allApps = db.prepare('SELECT * FROM apps WHERE kind = ?').all(kind).map(rowToApp);
    const appByKey = new Map(allApps.map(a => [`${a.store}:${a.id}`, a]));
    const { gpToIos, iosToGp } = getPairedMaps();

    const favByPl = new Map();
    favByPl.set(null, new Set());
    for (const pl of rawPlaylists) favByPl.set(pl.id, new Set());

    for (const f of favRows) {
      const key = `${f.store}:${f.app_id}`;
      if (!appByKey.has(key)) continue;
      const plId = favByPl.has(f.playlist_id) ? f.playlist_id : null;
      favByPl.get(plId).add(key);
    }

    const reqPl = Number(params.get('playlist')) || null;
    const activePl = favByPl.has(reqPl) ? reqPl : null;
    const playlists = [
      { id: null, name: null, count: favByPl.get(null).size },
      ...rawPlaylists.map(pl => ({ id: pl.id, name: pl.name, count: favByPl.get(pl.id).size })),
    ];

    const pickedKeys = favByPl.get(activePl) ?? new Set();
    const pickedApps = [];
    const seen = new Set();
    for (const k of pickedKeys) {
      const app = appByKey.get(k);
      if (!app || seen.has(k)) continue;
      pickedApps.push(app);
      seen.add(k);
      // Include sibling so dual-store figures show together
      if (app.store === 'gp' && gpToIos.has(app.id)) {
        const sk = `ios:${gpToIos.get(app.id)}`;
        if (appByKey.has(sk) && !seen.has(sk)) { pickedApps.push(appByKey.get(sk)); seen.add(sk); }
      } else if (app.store === 'ios' && iosToGp.has(app.id)) {
        const sk = `gp:${iosToGp.get(app.id)}`;
        if (appByKey.has(sk) && !seen.has(sk)) { pickedApps.push(appByKey.get(sk)); seen.add(sk); }
      }
    }

    const merged = sortRows(mergePairedRows(pickedApps, waveMap), sort, dir);
    const total = merged.length;
    const rows = merged.slice((page - 1) * pageSize, page * pageSize);
    return { total, page, pageSize, rows, owner: ownerName, playlist: activePl, playlists };
  }

  // Main charts / all games view
  let apps = db.prepare('SELECT * FROM apps WHERE kind = ?').all(kind).map(rowToApp);
  if (q) {
    apps = apps.filter(a =>
      a.title.toLowerCase().includes(q)
      || a.developer.toLowerCase().includes(q)
      || a.id.toLowerCase().includes(q)
    );
  } else {
    if (store === 'gp' || store === 'ios') apps = apps.filter(a => a.store === store);
    const catParam = params.get('category');
    if (catParam && catParam !== 'all' && kind === 'game') {
      const tokens = catParam.split(',').filter(Boolean);
      apps = apps.filter(a => matchesCategory(a, tokens));
    }
    const genreParam = params.get('genre');
    if (genreParam && genreParam !== 'all' && kind === 'app') {
      const genres = new Set(genreParam.split(',').filter(Boolean));
      apps = apps.filter(a => genres.has(a.genre));
    }
    const countryParam = params.get('country');
    if (countryParam && countryParam !== 'all' && kind === 'game') {
      const codes = new Set(countryParam.split(',').filter(Boolean));
      apps = apps.filter(a => a.countries.some(c => codes.has(c)));
    }
    const from = params.get('from');
    const to = params.get('to');
    if (from) apps = apps.filter(a => a.released && a.released >= from);
    if (to) apps = apps.filter(a => a.released && a.released <= to);

    const minRev = params.get('min_revenue') ? Number(params.get('min_revenue')) : null;
    const maxRev = params.get('max_revenue') ? Number(params.get('max_revenue')) : null;
    const minInstalls = params.get('min_installs') ? Number(params.get('min_installs')) : null;
    const maxInstalls = params.get('max_installs') ? Number(params.get('max_installs')) : null;
    const minDaily = params.get('min_daily') ? Number(params.get('min_daily')) : null;
    const maxDaily = params.get('max_daily') ? Number(params.get('max_daily')) : null;

    if (minRev != null) apps = apps.filter(a => (a.revenue_month ?? 0) >= minRev);
    if (maxRev != null) apps = apps.filter(a => (a.revenue_month ?? 0) <= maxRev);
    if (minInstalls != null) apps = apps.filter(a => { const v = totalDownloads(a); return v != null && v >= minInstalls; });
    if (maxInstalls != null) apps = apps.filter(a => { const v = totalDownloads(a); return v != null && v <= maxInstalls; });
    if (minDaily != null) apps = apps.filter(a => (a.downloads_daily ?? 0) >= minDaily);
    if (maxDaily != null) apps = apps.filter(a => (a.downloads_daily ?? 0) <= maxDaily);

    const fresh = params.get('fresh');
    if (fresh === '1') apps = apps.filter(a => a.fresh);
    else if (fresh === 'latest') apps = apps.filter(a => a.freshLatest);
    if (params.get('month') === '1') apps = apps.filter(a => a.hasThisMonth);
  }

  let rows;
  if (store === 'gp' || store === 'ios') {
    rows = apps.map(a => ({ ...a, stores: [a.store], listings: null }));
  } else {
    rows = mergePairedRows(apps, waveMap);
    // In "Tất cả game" (no specific store selected), include games from all tracked platforms (WeChat/Douyin, Steam, Web, Console).
    if (kind === 'game') {
      let extra = listExtraPlatformGames();
      if (q) {
        extra = extra.filter(g =>
          g.title.toLowerCase().includes(q)
          || g.developer.toLowerCase().includes(q)
          || g.genre.toLowerCase().includes(q)
          || g.id.toLowerCase().includes(q)
          || g.tags.some(t => t.toLowerCase().includes(q))
        );
      } else {
        const catParam = params.get('category');
        if (catParam && catParam !== 'all') {
          const tokens = catParam.split(',').filter(Boolean);
          extra = extra.filter(g => matchesExtraCategory(g, tokens));
        }
        const countryParam = params.get('country');
        if (countryParam && countryParam !== 'all') {
          const codes = new Set(countryParam.split(',').filter(Boolean));
          extra = extra.filter(g => g.countries.some(c => codes.has(c)));
        }
        const from = params.get('from');
        const to = params.get('to');
        if (from) extra = extra.filter(g => g.released && g.released >= from);
        if (to) extra = extra.filter(g => g.released && g.released <= to);

        const minRev = params.get('min_revenue') ? Number(params.get('min_revenue')) : null;
        const maxRev = params.get('max_revenue') ? Number(params.get('max_revenue')) : null;
        const minInstalls = params.get('min_installs') ? Number(params.get('min_installs')) : null;
        const maxInstalls = params.get('max_installs') ? Number(params.get('max_installs')) : null;
        const minDaily = params.get('min_daily') ? Number(params.get('min_daily')) : null;
        const maxDaily = params.get('max_daily') ? Number(params.get('max_daily')) : null;

        if (minRev != null) extra = extra.filter(g => (g.revenue_month ?? 0) >= minRev);
        if (maxRev != null) extra = extra.filter(g => (g.revenue_month ?? 0) <= maxRev);
        if (minInstalls != null) extra = extra.filter(g => { const v = totalDownloads(g); return v != null && v >= minInstalls; });
        if (maxInstalls != null) extra = extra.filter(g => { const v = totalDownloads(g); return v != null && v <= maxInstalls; });
        if (minDaily != null) extra = extra.filter(g => (g.downloads_daily ?? 0) >= minDaily);
        if (maxDaily != null) extra = extra.filter(g => (g.downloads_daily ?? 0) <= maxDaily);

        const fresh = params.get('fresh');
        if (fresh === '1') extra = extra.filter(g => g.fresh);
        else if (fresh === 'latest') extra = extra.filter(g => g.freshLatest);
        if (params.get('month') === '1') extra = extra.filter(g => g.hasThisMonth);
      }
      rows = [...rows, ...extra];
    }
  }

  rows = sortRows(rows, sort, dir);
  if (sort === 'free') {
    rows.forEach((r, idx) => { r.free_pos = idx + 1; });
  }
  const total = rows.length;
  return { total, page, pageSize, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
}

export function listSignals(params) {
  const kind = params.get('kind') === 'app' ? 'app' : 'game';
  const tags = new Set((params.get('tags') ?? '').split(',').filter(Boolean));
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const hideLocal = params.get('local') === '0';
  const sort = params.get('sort') || null;
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 100;
  const waveMap = getWaveMap(kind);

  const raw = db.prepare('SELECT * FROM apps WHERE kind = ? AND signal_kind IS NOT NULL').all(kind).map(rowToApp);
  let rows = mergePairedRows(raw, waveMap);

  const minRev = params.get('min_revenue') ? Number(params.get('min_revenue')) : null;
  const maxRev = params.get('max_revenue') ? Number(params.get('max_revenue')) : null;
  const minInstalls = params.get('min_installs') ? Number(params.get('min_installs')) : null;
  const maxInstalls = params.get('max_installs') ? Number(params.get('max_installs')) : null;
  const minDaily = params.get('min_daily') ? Number(params.get('min_daily')) : null;
  const maxDaily = params.get('max_daily') ? Number(params.get('max_daily')) : null;

  if (!q) {
    if (hideLocal) rows = rows.filter(r => !r.is_local_cjk);
    if (minRev != null) rows = rows.filter(r => r.listings.some(l => (l.revenue_month ?? 0) >= minRev));
    if (maxRev != null) rows = rows.filter(r => r.listings.some(l => (l.revenue_month ?? 0) <= maxRev));
    if (minInstalls != null) rows = rows.filter(r => r.listings.some(l => { const v = totalDownloads(l); return v != null && v >= minInstalls; }));
    if (maxInstalls != null) rows = rows.filter(r => r.listings.some(l => { const v = totalDownloads(l); return v != null && v <= maxInstalls; }));
    if (minDaily != null) rows = rows.filter(r => r.listings.some(l => (l.downloads_daily ?? 0) >= minDaily));
    if (maxDaily != null) rows = rows.filter(r => r.listings.some(l => (l.downloads_daily ?? 0) <= maxDaily));
  }

  const counts = { launch: 0, steady: 0, growth: 0, decline: 0, iaa: 0, fresh: 0 };
  for (const r of rows) {
    if (r.kind && r.kind in counts) counts[r.kind]++;
    if (r.iaa) counts.iaa++;
    if (r.fresh) counts.fresh++;
  }

  if (q) {
    rows = rows.filter(r => r.title.toLowerCase().includes(q) || r.developer.toLowerCase().includes(q));
  } else if (tags.size) {
    rows = rows.filter(r => {
      const kindTags = [...tags].filter(t => ['launch', 'steady', 'growth', 'decline'].includes(t));
      if (kindTags.length && !kindTags.includes(r.kind)) return false;
      if (tags.has('iaa') && !r.iaa) return false;
      if (tags.has('fresh') && !r.fresh) return false;
      return true;
    });
  }

  rows = sort ? sortRows(rows, sort, dir) : sortRows(rows, 'revenue_month', 'desc');
  const total = rows.length;
  return {
    day: new Date().toLocaleDateString('en-CA'),
    total,
    page,
    pageSize,
    counts,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
  };
}

export function listWaves(kind = 'game') {
  const waves = db.prepare('SELECT * FROM waves WHERE kind = ? ORDER BY downloads_month DESC').all(kind);
  const apps = db.prepare('SELECT * FROM apps WHERE kind = ? AND wave_index IS NOT NULL').all(kind).map(rowToApp);
  return {
    day: new Date().toLocaleDateString('en-CA'),
    waves: waves.map(w => {
      const games = apps
        .filter(a => a.wave_index === w.wave_index)
        .sort((a, b) => (b.downloads_month ?? 0) - (a.downloads_month ?? 0))
        .map(g => ({
          store: g.store,
          id: g.id,
          title: g.title,
          developer: g.developer,
          icon: g.icon,
          downloads_month: g.downloads_month,
          revenue_month: g.revenue_month,
        }));
      return {
        words: parseJson(w.words_json, []),
        developers: w.developers,
        downloads_month: w.downloads_month,
        revenue_month: w.revenue_month,
        games,
      };
    }),
  };
}

export function listLinked() {
  const rows = db.prepare('SELECT * FROM linked_groups ORDER BY revenue_month DESC').all();
  return {
    day: new Date().toLocaleDateString('en-CA'),
    groups: rows.map(r => ({
      members: parseJson(r.members_json, []),
      accounts: parseJson(r.accounts_json, []),
      games: parseJson(r.games_json, []),
      revenue_month: r.revenue_month,
      downloads_month: r.downloads_month,
    })),
  };
}

export function getAppDetail(store, id) {
  const row = db.prepare('SELECT * FROM apps WHERE store = ? AND id = ?').get(store, id);
  if (!row) return null;
  const app = rowToApp(row);
  let sibling = null;
  if (store === 'gp') {
    const pair = db.prepare("SELECT ios_id FROM pairs WHERE gp_id = ? AND status = 'paired'").get(id);
    if (pair) {
      const s = db.prepare('SELECT store, id, title FROM apps WHERE store = ? AND id = ?').get('ios', pair.ios_id);
      if (s) sibling = s;
    }
  } else {
    const pair = db.prepare("SELECT gp_id FROM pairs WHERE ios_id = ? AND status = 'paired'").get(id);
    if (pair) {
      const s = db.prepare('SELECT store, id, title FROM apps WHERE store = ? AND id = ?').get('gp', pair.gp_id);
      if (s) sibling = s;
    }
  }
  return {
    app,
    sibling,
    spy: app.spy,
    admob: app.admob,
    apk: app.apk,
    publisherCountry: app.publisher_country,
    metaAds: app.metaAds,
    appleAds: app.appleAds,
  };
}

export function getDeveloper(store, id) {
  const row = db.prepare('SELECT * FROM apps WHERE store = ? AND id = ?').get(store, id);
  if (!row) return null;
  const app = rowToApp(row);
  const games = db.prepare('SELECT * FROM apps WHERE store = ? AND developer = ?').all(store, app.developer).map(r => {
    const g = rowToApp(r);
    return {
      id: g.id,
      title: g.title,
      icon: g.icon,
      url: g.url,
      genre: g.genre,
      released: g.released,
      installs: g.downloads_exact ?? g.downloads_lifetime ?? g.installs,
      downloads_daily: g.downloads_daily,
      downloads_month: g.downloads_month,
      revenue_month: g.revenue_month,
      revenue_lifetime: g.revenue_lifetime,
      monthly: g.monthly,
      tracked: true,
    };
  });
  return {
    developer: app.developer,
    url: store === 'gp'
      ? `https://play.google.com/store/apps/developer?id=${encodeURIComponent(app.developer)}`
      : `https://apps.apple.com/us/developer/${encodeURIComponent(app.developer)}`,
    storeError: null,
    app: { store: app.store, id: app.id, title: app.title, country: app.country },
    country: app.publisher_country,
    games,
    admob: app.admob,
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

export function listMinigames(params, userEmail) {
  const view = params.get('view');
  const rankList = params.get('rank') || 'bestseller';
  const tags = new Set((params.get('tags') ?? '').split(',').filter(Boolean));
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || null;
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';

  const listOrder = [rankList, 'bestseller', 'popular', 'most_played'];
  let rows = db.prepare('SELECT * FROM minigames').all().map(r => {
    const ranks = parseJson(r.ranks_json, []);
    ranks.sort((a, b) => {
      const ia = listOrder.indexOf(a.list);
      const ib = listOrder.indexOf(b.list);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.rank - b.rank;
    });
    return {
      platform: r.platform,
      id: r.id,
      name: r.name,
      nameEn: r.name_en,
      publisher: r.publisher,
      genre: r.genre,
      desc: r.description,
      icon: r.icon,
      first_seen: r.first_seen,
      fresh: Boolean(r.fresh),
      rising: Boolean(r.rising),
      ranks,
      apk: parseJson(r.apk_json, null),
      listings: parseJson(r.listings_json, []),
    };
  });

  if (view === 'saved') {
    const favs = new Set(db.prepare('SELECT store, app_id FROM favorites WHERE user_email = ?').all(userEmail ?? '').map(f => `${f.store}:${f.app_id}`));
    rows = rows.filter(r => favs.has(`${r.platform}:${r.id}`) || r.listings.some(l => favs.has(`${l.store}:${l.id}`)));
  }

  const counts = {
    fresh: rows.filter(r => r.fresh).length,
    rising: rows.filter(r => r.rising).length,
  };

  if (q) {
    rows = rows.filter(r =>
      r.name.toLowerCase().includes(q)
      || (r.nameEn ?? '').toLowerCase().includes(q)
      || (r.publisher ?? '').toLowerCase().includes(q)
      || r.listings.some(l => (l.title ?? '').toLowerCase().includes(q) || (l.developer ?? '').toLowerCase().includes(q))
    );
  } else if (tags.size && view !== 'saved') {
    rows = rows.filter(r => (!tags.has('fresh') || r.fresh) && (!tags.has('rising') || r.rising));
  }

  const metricOf = (row, key) => {
    if (!row.listings.length) return -1;
    if (key === 'released') {
      const vals = row.listings.map(l => Date.parse(l.released || '')).filter(Number.isFinite);
      return vals.length ? Math.max(...vals) : -1;
    }
    const sum = row.listings.reduce((s, l) => s + (l[key] ?? 0), 0);
    return sum > 0 ? sum : -1;
  };

  if (sort) {
    const sign = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const va = metricOf(a, sort);
      const vb = metricOf(b, sort);
      if (va < 0 || vb < 0) return (va < 0) - (vb < 0);
      return (va - vb) * sign || (a.platform === 'wx' ? 0 : 1) - (b.platform === 'wx' ? 0 : 1);
    });
  } else {
    rows.sort((a, b) => {
      const ra = a.ranks.find(r => r.list === rankList)?.rank ?? 999;
      const rb = b.ranks.find(r => r.list === rankList)?.rank ?? 999;
      if (ra !== rb) return ra - rb;
      if (a.platform !== b.platform) return a.platform === 'wx' ? -1 : 1;
      return metricOf(b, 'revenue_month') - metricOf(a, 'revenue_month');
    });
  }

  return { day: new Date().toLocaleDateString('en-CA'), total: rows.length, counts, rows };
}

export function listSteam(params) {
  const list = params.get('list') || 'top';
  const tag = params.get('tag') || '';
  const tone = params.get('tone') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'revenue';
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  let all = db.prepare('SELECT * FROM steam_games').all().map(r => ({
    id: r.id,
    title: r.title,
    developer: r.developer,
    list_type: r.list_type,
    capsule: r.capsule,
    hero: r.hero,
    released: r.released,
    price: r.price,
    review_summary: r.review_summary,
    review_tone: r.review_tone,
    review_count: r.review_count,
    tags: parseJson(r.tags_json, []),
    ccu: r.ccu,
    owners_est: r.owners_est,
    revenue_est: r.revenue_est,
    mobiles: parseJson(r.mobiles_json, []),
    ranks: parseJson(r.ranks_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description,
  }));

  const tags = [...new Set(all.flatMap(g => g.tags))].sort();
  let rows = all;
  if (list && list !== 'all' && list !== 'top') {
    if (list === 'indie') rows = rows.filter(g => g.list_type === 'indie' || g.tags.includes('Indie'));
    else if (list === 'trending') rows = rows.filter(g => g.list_type === 'trending' || g.ccu >= 15000);
    else rows = rows.filter(g => g.list_type === list);
  }
  if (tag) rows = rows.filter(g => g.tags.includes(tag));
  if (tone) rows = rows.filter(g => g.review_tone === tone);
  if (q) rows = rows.filter(g => g.title.toLowerCase().includes(q) || g.developer.toLowerCase().includes(q));

  const sign = dir === 'asc' ? 1 : -1;
  const val = g => (sort === 'released' ? (g.released || '') : sort === 'price' ? (g.price ?? 0) : sort === 'ccu' ? (g.ccu ?? 0) : sort === 'owners' ? (g.owners_est ?? 0) : (g.revenue_est ?? 0));
  rows.sort((a, b) => (val(a) < val(b) ? -sign : val(a) > val(b) ? sign : 0));

  return {
    total: rows.length,
    page,
    pageSize,
    tags,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
  };
}

export function listWebGames(params) {
  const source = params.get('source') || '';
  const genre = params.get('genre') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'rank';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM web_games').all().map(r => ({
    id: r.id,
    source: r.source,
    title: r.title,
    developer: r.developer || '',
    genre: r.genre || 'Casual',
    platform: r.platform || 'HTML5',
    thumbnail: r.thumbnail || '',
    play_url: r.play_url || '',
    store_url: r.store_url || '',
    released: r.released,
    rank: r.rank ?? 999,
    tags: parseJson(r.tags_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description || '',
    mobiles: parseJson(r.mobiles_json, []),
  }));

  const genres = [...new Set(all.map(g => g.genre).filter(Boolean))].sort();
  const sources = {
    gamedistribution: all.filter(g => g.source === 'gamedistribution').length,
    freetogame: all.filter(g => g.source === 'freetogame').length,
    itch: all.filter(g => g.source === 'itch').length,
  };

  let rows = all;
  if (source) rows = rows.filter(g => g.source === source);
  if (genre) rows = rows.filter(g => g.genre === genre);
  if (q) {
    rows = rows.filter(g =>
      g.title.toLowerCase().includes(q)
      || g.developer.toLowerCase().includes(q)
      || g.genre.toLowerCase().includes(q)
      || g.tags.some(t => t.toLowerCase().includes(q))
    );
  }

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    if (sort === 'released') {
      if (!a.released && !b.released) return 0;
      if (!a.released) return 1;
      if (!b.released) return -1;
      return a.released.localeCompare(b.released) * sign;
    }
    return ((a.rank ?? 999) - (b.rank ?? 999)) * sign || a.title.localeCompare(b.title);
  });

  return {
    total: rows.length,
    page,
    pageSize,
    genres,
    sources,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
  };
}

export function listConsoleGames(params) {
  const platform = params.get('platform') || '';
  const genre = params.get('genre') || '';
  const pricing = params.get('pricing') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'rank';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM console_games').all().map(r => ({
    platform: r.platform,
    id: r.id,
    title: r.title,
    publisher: r.publisher || '',
    genre: r.genre || 'Game',
    sub_platforms: parseJson(r.sub_platforms_json, []),
    cover: r.cover || '',
    hero: r.hero || '',
    released: r.released,
    price: r.price ?? 0,
    base_price: r.base_price ?? 0,
    discount_pct: r.discount_pct ?? 0,
    currency: r.currency || 'USD',
    score: r.score,
    ratings: r.ratings,
    rank: r.rank ?? 999,
    chart: r.chart || '',
    store_url: r.store_url || '',
    tags: parseJson(r.tags_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description || '',
  }));

  const genres = [...new Set(all.map(g => g.genre).filter(Boolean))].sort();
  const counts = {
    ps: all.filter(g => g.platform === 'ps').length,
    xbox: all.filter(g => g.platform === 'xbox').length,
    nintendo: all.filter(g => g.platform === 'nintendo').length,
  };

  let rows = all;
  if (platform) rows = rows.filter(g => g.platform === platform);
  if (genre) rows = rows.filter(g => g.genre === genre);
  if (pricing === 'free') rows = rows.filter(g => (g.price ?? 0) === 0);
  else if (pricing === 'paid') rows = rows.filter(g => (g.price ?? 0) > 0);
  else if (pricing === 'discount') rows = rows.filter(g => (g.discount_pct ?? 0) > 0);
  if (q) {
    rows = rows.filter(g =>
      g.title.toLowerCase().includes(q)
      || g.publisher.toLowerCase().includes(q)
      || g.genre.toLowerCase().includes(q)
    );
  }

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    if (sort === 'price') return ((a.price ?? 0) - (b.price ?? 0)) * sign;
    if (sort === 'discount') return ((a.discount_pct ?? 0) - (b.discount_pct ?? 0)) * sign;
    if (sort === 'score') {
      if (a.score == null && b.score == null) return 0;
      if (a.score == null) return 1;
      if (b.score == null) return -1;
      return (a.score - b.score) * sign;
    }
    if (sort === 'released') {
      if (!a.released && !b.released) return 0;
      if (!a.released) return 1;
      if (!b.released) return -1;
      return a.released.localeCompare(b.released) * sign;
    }
    return ((a.rank ?? 999) - (b.rank ?? 999)) * sign || a.title.localeCompare(b.title);
  });

  return {
    total: rows.length,
    page,
    pageSize,
    genres,
    counts,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
  };
}

export function listTrends(params) {
  const tab = params.get('tab') === 'google' ? 'google' : 'youtube';
  const geo = (params.get('geo') || '').toUpperCase();
  const category = params.get('category') || '';
  const gamingOnly = params.get('gaming') === '1';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || (tab === 'youtube' ? 'views' : 'traffic');
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';

  const allYt = db.prepare('SELECT * FROM youtube_videos').all();
  const allGg = db.prepare('SELECT * FROM google_trends').all();

  const categories = [...new Set(allYt.map(v => v.category).filter(Boolean))].sort();
  const geos = [...new Set(allGg.map(g => g.geo).filter(Boolean))].sort();
  const counts = {
    youtube: allYt.length,
    google: allGg.length,
    googleGaming: allGg.filter(g => g.is_gaming).length,
  };

  if (tab === 'google') {
    let rows = allGg.map(r => ({
      id: r.id,
      source: r.source,
      geo: r.geo,
      keyword: r.keyword,
      traffic: r.traffic || '',
      traffic_num: r.traffic_num ?? 0,
      is_gaming: Boolean(r.is_gaming),
      rank: r.rank ?? 999,
      picture: r.picture || '',
      news_title: r.news_title || '',
      news_url: r.news_url || '',
      news_source: r.news_source || '',
      published_at: r.published_at || '',
    }));
    if (geo) rows = rows.filter(r => r.geo === geo);
    if (gamingOnly) rows = rows.filter(r => r.is_gaming);
    if (q) rows = rows.filter(r => r.keyword.toLowerCase().includes(q) || r.news_title.toLowerCase().includes(q) || r.news_source.toLowerCase().includes(q));

    const sign = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (sort === 'rank') return (a.rank - b.rank) * (dir === 'asc' ? 1 : -1);
      return ((a.traffic_num ?? 0) - (b.traffic_num ?? 0)) * sign || a.rank - b.rank;
    });
    return { tab, total: rows.length, counts, geos, categories, rows };
  }

  let rows = allYt.map(r => ({
    id: r.id,
    title: r.title,
    channel: r.channel || '',
    category: r.category || '',
    views_text: r.views_text || '',
    views_num: r.views_num ?? 0,
    published_text: r.published_text || '',
    duration: r.duration || '',
    thumbnail: r.thumbnail || '',
    url: r.url || `https://www.youtube.com/watch?v=${r.id}`,
  }));
  if (category) rows = rows.filter(r => r.category === category);
  if (q) rows = rows.filter(r => r.title.toLowerCase().includes(q) || r.channel.toLowerCase().includes(q));

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    return ((a.views_num ?? 0) - (b.views_num ?? 0)) * sign;
  });

  return { tab, total: rows.length, counts, geos, categories, rows };
}

