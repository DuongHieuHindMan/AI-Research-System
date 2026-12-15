// Trends platform: Google Trends + YouTube gaming videos (see ./sources). Owns google_trends and youtube_videos.
import { db } from '../../db.js';
import { listTrends } from './repo.js';

const GG_COLS = 'id, source, geo, keyword, traffic, traffic_num, is_gaming, rank, picture, news_title, news_url, news_source, published_at, synced_at';

export default {
  id: 'trends',
  label: 'Trends',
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
      // Per-geo / per-feed lines as before; a source that threw outright shows as one error line.
      const report = results.flatMap(r => r.error ? [{ source: r.source.label, count: 0, error: r.error }] : r.raw.report);
      return { report, count: results.reduce((n, r) => n + r.items.length, 0), errors: report.filter(x => x.error).length };
    },
  },

  metricsOf(item, source) {
    if (source.id === 'youtube') return [{ game_id: item.id, metric: 'views', value: item.views_num, kind: 'exact' }];
    const game_id = `${item.source}:${item.geo}:${item.keyword}`;
    return [
      { game_id, metric: 'rank', value: item.rank, kind: 'rank' },
      { game_id, metric: 'search_traffic', value: item.traffic_num, kind: 'estimate' },
    ];
  },

  routes: [
    { method: 'GET', path: /^\/api\/trends$/, handler: ctx => ctx.json(listTrends(ctx.searchParams)) },
  ],

  counts: () => ({
    trends: db.prepare('SELECT COUNT(*) AS n FROM google_trends').get().n,
    youtube: db.prepare('SELECT COUNT(*) AS n FROM youtube_videos').get().n,
  }),
};
