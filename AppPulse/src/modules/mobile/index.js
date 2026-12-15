// Mobile stores (Google Play + App Store): the base view of the app, not a section.
// Owns apps, pairs, waves, linked_groups and credit_log. Does not use the source runner: sync.run fetches the stores
// (./lib), then every estimate provider (./estimates/*.js, see ./estimates.js).
import { db } from '../../db.js';
import { providers } from './estimates.js';
import { mobileMeta } from './repo.js';
import { routes } from './routes.js';
import { rebuildPairsSignalsWavesAndLinks, runStoreSync } from './sync.js';

export default {
  id: 'mobile',
  label: 'Mobile (Google Play · App Store)',
  order: 0, // first: its routes, its clearMock and its sync come before the other platforms
  api: 'apps',
  free: false,
  section: false,

  migrate(db) {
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
    `);
  },

  sync: {
    label: 'Đồng bộ Google Play · App Store',
    // charts + details, then one step per sync-time estimate provider
    get steps() { return 2 + providers('batch', 'both').length; },
    run: runStoreSync,
  },

  afterSync: rebuildPairsSignalsWavesAndLinks,

  // Mock SVG-icon entries go, so only real store items remain.
  clearMock: () => db.exec("DELETE FROM apps WHERE icon LIKE '/icon/local/%'; DELETE FROM pairs;"),

  meta: mobileMeta,
  // Store counts are top-level /api/meta fields (see meta), so nothing is added to extraCounts.
  counts: () => ({}),

  routes,
};
