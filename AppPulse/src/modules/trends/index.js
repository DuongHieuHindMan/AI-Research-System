// Trend Radar platform: Google Trends + YouTube gaming videos + cross-platform trending terms (see ./sources).
// Owns google_trends, youtube_videos and trend_terms (one row per source x geo x term x day; see ./radar.js for scoring).
import { db } from '../../db.js';
import { listTrends } from './repo.js';
import { clearRadarCache, radar, suggest, termDetail } from './radar.js';
import { isKnownTitle } from './supply.js';
import { GAMING_KEYWORDS_RE, termKey } from './util.js';

const RETENTION_DAYS = 90;
const today = () => new Date().toLocaleDateString('en-CA');

const GG_COLS = 'id, source, geo, keyword, traffic, traffic_num, is_gaming, rank, picture, news_title, news_url, news_source, published_at, synced_at';

// A source that answered with rows replaces its own rows of today; failed/empty/disabled sources leave older days untouched.
function saveTerms(results, nowIso) {
  const day = today();
  const ins = db.prepare(`INSERT OR IGNORE INTO trend_terms (source, geo, term, term_key, rank, score, score_label, url, category, is_game, day, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const perSource = {};
  db.exec('BEGIN');
  try {
    for (const r of results) {
      if (r.error || !r.items.length || r.source.id === 'youtube') continue;
      const terms = r.source.id === 'google-trends'
        ? r.items.filter(i => i.source === 'google_trends').map(i => ({
          geo: i.geo, term: i.keyword, rank: i.rank, score: i.traffic_num, score_label: i.traffic,
          url: `https://trends.google.com/trends/explore?q=${encodeURIComponent(i.keyword)}&geo=${i.geo}`, is_game: i.is_gaming,
        }))
        : r.items;
      db.prepare('DELETE FROM trend_terms WHERE source = ? AND day = ?').run(r.source.id, day);
      let n = 0;
      for (const t of [...terms].sort((a, b) => a.rank - b.rank)) { // best rank wins the (geo, term) primary key
        const key = termKey(t.term);
        if (!key) continue;
        const isGame = t.is_game ?? (GAMING_KEYWORDS_RE.test(t.term) || isKnownTitle(key) ? 1 : 0);
        n += ins.run(r.source.id, t.geo, t.term, key, t.rank, t.score ?? null, t.score_label ?? '', t.url ?? '', t.category ?? '', isGame ? 1 : 0, day, nowIso).changes;
      }
      perSource[r.source.id] = n;
    }
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400e3).toLocaleDateString('en-CA');
    db.prepare('DELETE FROM trend_terms WHERE day < ?').run(cutoff);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  clearRadarCache();
  return perSource;
}

export default {
  id: 'trends',
  label: 'Trend Radar',
  order: 60,
  api: 'trends',
  ui: { script: './trends-ui.js', init: 'initTrends' },
  inAllGames: false,
  gameCountKeys: [],

  migrate(db) {
    db.exec(`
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

      CREATE TABLE IF NOT EXISTS trend_terms (
        source TEXT NOT NULL,
        geo TEXT NOT NULL,
        term TEXT NOT NULL,
        term_key TEXT NOT NULL,
        rank INTEGER NOT NULL,
        score REAL,
        score_label TEXT,
        url TEXT,
        category TEXT,
        is_game INTEGER NOT NULL DEFAULT 0,
        day TEXT NOT NULL,
        synced_at TEXT,
        PRIMARY KEY (source, geo, term_key, day)
      );
      CREATE INDEX IF NOT EXISTS trend_terms_by_term ON trend_terms (day, term_key);
      CREATE INDEX IF NOT EXISTS trend_terms_by_source ON trend_terms (source, geo, day);
    `);
  },

  sync: {
    label: 'Đồng bộ Google Trends & YouTube Gaming Video',
    // Each table is wiped only when its own source answered with rows; otherwise yesterday's rows stay.
    save(results) {
      const nowIso = new Date().toISOString();
      const byId = Object.fromEntries(results.map(r => [r.source.id, r]));
      const ok = r => r && !r.error && r.items.length;
      const gg = byId['google-trends'];
      const yt = byId.youtube;
      if (ok(gg)) {
        db.exec('DELETE FROM google_trends');
        const ins = db.prepare(`INSERT OR REPLACE INTO google_trends (${GG_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const r of gg.items) {
          ins.run(r.id, r.source, r.geo, r.keyword, r.traffic, r.traffic_num, r.is_gaming, r.rank,
            r.picture, r.news_title, r.news_url, r.news_source, r.published_at, nowIso);
        }
      }
      if (ok(yt)) {
        db.exec('DELETE FROM youtube_videos');
        const ins = db.prepare(`
          INSERT OR REPLACE INTO youtube_videos (
            id, title, channel, category, views_text, views_num, published_text, duration, thumbnail, url, synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const v of yt.items) {
          ins.run(v.id, v.title, v.channel, v.category, v.views_text, v.views_num, v.published_text, v.duration, v.thumbnail, v.url, nowIso);
        }
      }
      const terms = saveTerms(results, nowIso);
      // Per-geo / per-feed lines as before; a source that threw outright shows as one error line.
      const report = results.flatMap(r => r.error ? [{ source: r.source.label, count: 0, error: r.error }] : r.raw.report);
      return { report, count: results.reduce((n, r) => n + r.items.length, 0), errors: report.filter(x => x.error).length, terms };
    },
  },

  metricsOf(item, source) {
    if (source.id !== 'youtube' && source.id !== 'google-trends') return []; // radar terms live in trend_terms, not game_metrics
    if (source.id === 'youtube') return [{ game_id: item.id, metric: 'views', value: item.views_num, kind: 'exact' }];
    const game_id = `${item.source}:${item.geo}:${item.keyword}`;
    return [
      { game_id, metric: 'rank', value: item.rank, kind: 'rank' },
      { game_id, metric: 'search_traffic', value: item.traffic_num, kind: 'estimate' },
    ];
  },

  routes: [
    { method: 'GET', path: /^\/api\/trends$/, handler: ctx => ctx.json(listTrends(ctx.searchParams)) },
    { method: 'GET', path: /^\/api\/trends\/radar$/, handler: ctx => ctx.json(radar(ctx.searchParams, ctx.platform)) },
    { method: 'GET', path: /^\/api\/trends\/term$/, handler: ctx => ctx.json(termDetail(ctx.searchParams)) },
    { method: 'GET', path: /^\/api\/trends\/suggest$/, handler: async ctx => ctx.json(await suggest(ctx.searchParams)) },
  ],

  counts: () => ({
    trends: db.prepare('SELECT COUNT(*) AS n FROM google_trends').get().n,
    youtube: db.prepare('SELECT COUNT(*) AS n FROM youtube_videos').get().n,
  }),
};
