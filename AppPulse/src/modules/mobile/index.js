// Mobile stores (Google Play + App Store): the base view of the app, not a section.
// Owns apps (+ its search index apps_fts), pairs, waves, linked_groups and credit_log. Does not use the source runner:
// sync.run fetches the stores (./lib), then every estimate provider (./estimates/*.js, see ./estimates.js).
import { db } from '../../db.js';
import { providers } from './estimates.js';
import { hasSpyApiKey, normalizeCategory, spyEnabled } from './lib/appstorespy.js';
import { mobileMeta } from './repo.js';
import { routes } from './routes.js';
import { finishStoreSync, getDailyRefreshConfig, rebuildPairsSignalsWavesAndLinks, refreshDailyInstalls, runSpyCatalogueSync, runStoreSync } from './sync.js';

// App Store games stored before normalizeCategory read the GAMES_ prefix have genre 'GAMES PUZZLE' and category
// "GAMES PUZZLE", which no category or genre filter matches: they are rewritten once, the way it reads them now.
function fixAppStoreGenres(db) {
  const DONE = 'mobile_ios_genres_fixed';
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(DONE)) return;
  const where = "store = 'ios' AND kind = 'game' AND genre LIKE 'GAMES %'";
  const old = db.prepare(`SELECT DISTINCT genre FROM apps WHERE ${where}`).all().map(r => r.genre);
  db.exec('BEGIN');
  try {
    if (old.length) {
      // One pass over the table, whatever the number of genres.
      const fixed = old.map(g => normalizeCategory('ios', g.replace(/ /g, '_'), 'GAME'));
      const cases = old.map(() => 'WHEN ? THEN ?').join(' ');
      db.prepare(`UPDATE apps SET genre = CASE genre ${cases} END, categories_json = CASE genre ${cases} END WHERE ${where}`)
        .run(...old.flatMap((g, i) => [g, fixed[i].genre]), ...old.flatMap((g, i) => [g, JSON.stringify(fixed[i].categories)]));
    }
    db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(DONE, JSON.stringify(new Date().toISOString()));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export default {
  id: 'mobile',
  label: 'Mobile (Google Play · App Store)',
  order: 0, // first: its routes, its clearMock and its sync come before the other platforms
  api: 'apps',
  free: false,
  section: false,

  migrate(db) {
    const hadSearchIndex = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'apps_fts'").get();
    db.exec(`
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

      CREATE INDEX IF NOT EXISTS idx_apps_kind_store_rev ON apps (kind, store, revenue_month DESC);
      CREATE INDEX IF NOT EXISTS idx_apps_kind_rev ON apps (kind, revenue_month DESC);
      CREATE INDEX IF NOT EXISTS idx_apps_kind_dl ON apps (kind, downloads_month DESC);
      CREATE INDEX IF NOT EXISTS idx_apps_kind_daily ON apps (kind, downloads_daily DESC);
      CREATE INDEX IF NOT EXISTS idx_apps_kind_released ON apps (kind, released DESC);
      CREATE INDEX IF NOT EXISTS idx_apps_kind_released_year ON apps (kind, substr(released, 1, 4));
      CREATE INDEX IF NOT EXISTS idx_apps_kind_signal ON apps (kind, signal_kind) WHERE signal_kind IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_apps_kind_wave ON apps (kind, wave_index) WHERE wave_index IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_apps_store_dev ON apps (store, developer);
      CREATE INDEX IF NOT EXISTS idx_apps_title_nocase ON apps (title COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_pairs_ios ON pairs (ios_id, status);
      CREATE INDEX IF NOT EXISTS idx_pairs_gp ON pairs (gp_id, status);

      CREATE VIRTUAL TABLE IF NOT EXISTS apps_fts USING fts5(
        title,
        developer,
        id,
        store UNINDEXED,
        kind UNINDEXED,
        content='apps',
        content_rowid='rowid'
      );
      CREATE TRIGGER IF NOT EXISTS apps_ai AFTER INSERT ON apps BEGIN
        INSERT INTO apps_fts(rowid, title, developer, id, store, kind) VALUES (new.rowid, new.title, new.developer, new.id, new.store, new.kind);
      END;
      CREATE TRIGGER IF NOT EXISTS apps_ad AFTER DELETE ON apps BEGIN
        INSERT INTO apps_fts(apps_fts, rowid, title, developer, id, store, kind) VALUES('delete', old.rowid, old.title, old.developer, old.id, old.store, old.kind);
      END;
      CREATE TRIGGER IF NOT EXISTS apps_au AFTER UPDATE OF title, developer, id ON apps BEGIN
        INSERT INTO apps_fts(apps_fts, rowid, title, developer, id, store, kind) VALUES('delete', old.rowid, old.title, old.developer, old.id, old.store, old.kind);
        INSERT INTO apps_fts(rowid, title, developer, id, store, kind) VALUES (new.rowid, new.title, new.developer, new.id, new.store, new.kind);
      END;
    `);
    // The triggers only index rows written from now on: a database older than the search index is indexed once here,
    // or the list search and /api/find would find none of its apps.
    if (!hadSearchIndex) db.exec("INSERT INTO apps_fts(apps_fts) VALUES('rebuild')");
    fixAppStoreGenres(db);
  },

  sync: {
    label: 'Đồng bộ Google Play · App Store',
    // charts + details, one step per sync-time estimate provider that is on, and AppstoreSpy's catalogue and 12-month charts
    steps: options => 2 + providers('batch', 'both').filter(p => p.enabled?.({ options }) !== false).length + (spyEnabled(options) ? 2 : 0),
    run: runStoreSync,
    finish: finishStoreSync,
  },

  afterSync: rebuildPairsSignalsWavesAndLinks,

  // Mock SVG-icon entries go, so only real store items remain.
  clearMock: () => db.exec("DELETE FROM apps WHERE icon LIKE '/icon/local/%'; DELETE FROM pairs;"),

  meta: mobileMeta,
  // Store counts are top-level /api/meta fields (see meta), so nothing is added to extraCounts.
  counts: () => ({}),

  routes,

  // node src/sync.js --spy-catalogue | --refresh-daily
  cli: {
    '--spy-catalogue': async () => {
      console.log('Starting AppstoreSpy catalogue expansion (GP + iOS games & apps)...');
      console.log('Catalogue sync finished:', JSON.stringify(await runSpyCatalogueSync(), null, 2));
    },
    '--refresh-daily': async () => {
      const cfg = getDailyRefreshConfig();
      console.log(`Refreshing daily installs (up to ${cfg.limit} games, keeping ${cfg.minReserve} credits)...`);
      console.log(JSON.stringify(await refreshDailyInstalls({ limit: cfg.limit, minReserve: cfg.minReserve })));
    },
  },

  startupLog: () => [`AppstoreSpy API: ${hasSpyApiKey() ? 'ACTIVE (APPSTORESPY_API_KEY loaded)' : 'OFF (chưa điền APPSTORESPY_API_KEY trong .env)'}`],
};
