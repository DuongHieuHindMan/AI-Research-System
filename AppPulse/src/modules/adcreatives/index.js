// Ads platform (Quảng cáo): game ad creatives by type (video / image / playable / text …) from the sources in ./sources.
// Owns ad_creatives (one row per creative, id = <source>:<creative id>) and ads_state (per-source cursors: which publishers were
// read and when). Not a game list: it stays out of game totals and the shared games / game_metrics tables, because most sources
// name an advertiser account, not a game.
import { db } from '../../db.js';
import { getAd, listAdvertisers, listAds, listSources } from './repo.js';
import { setState } from './state.js';
import { nameKey } from './util.js';

const RETENTION_DAYS = 90; // creatives not re-read for this long are dropped
const daysAgo = d => new Date(Date.now() - d * 86400e3).toISOString();

const ads = {
  id: 'adcreatives',
  label: 'Quảng cáo',
  order: 70,
  api: 'ads',
  icon: '/img/ads.svg',
  ui: { script: './ads-ui.js', init: 'initAds' },
  inAllGames: false,
  gameCountKeys: [],

  migrate(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ad_creatives (
        id TEXT PRIMARY KEY,                 -- <source>:<creative id>
        source TEXT NOT NULL,
        type TEXT NOT NULL,                  -- video | image | playable | text | html | gif | carousel | unknown
        advertiser TEXT NOT NULL DEFAULT '',
        advertiser_key TEXT NOT NULL DEFAULT '',   -- nameKey(advertiser): the same company on several sources merges
        advertiser_id TEXT,
        game TEXT NOT NULL DEFAULT '',
        title_key TEXT NOT NULL DEFAULT '',  -- nameKey(game): link to the game lists
        text TEXT NOT NULL DEFAULT '',
        thumb_url TEXT, preview_url TEXT, landing_url TEXT, page_url TEXT,
        media_json TEXT NOT NULL DEFAULT '[]',     -- networks / placements the source names
        regions_json TEXT NOT NULL DEFAULT '[]',
        first_seen TEXT, last_seen TEXT, days_running INTEGER,
        impressions REAL, impressions_label TEXT NOT NULL DEFAULT '', impressions_kind TEXT NOT NULL DEFAULT '',  -- kind: exact | estimate | band
        extra_json TEXT NOT NULL DEFAULT '{}',
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ad_creatives_type ON ad_creatives (type, last_seen);
      CREATE INDEX IF NOT EXISTS ad_creatives_source ON ad_creatives (source, advertiser_id);
      CREATE INDEX IF NOT EXISTS ad_creatives_adv ON ad_creatives (advertiser_key);
      CREATE TABLE IF NOT EXISTS ads_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  },

  sync: {
    label: 'Đồng bộ Quảng cáo (Google Ads Transparency · Meta Ad Library · AppGrowing)',
    // A source that answered with rows replaces the rows of the advertiser accounts it read to the end and adds the rest;
    // failed, empty or key-less sources leave every old row alone. Cursors are saved even for a source with no creatives.
    save(results) {
      const nowIso = new Date().toISOString();
      const ins = db.prepare(`INSERT OR REPLACE INTO ad_creatives (id, source, type, advertiser, advertiser_key, advertiser_id, game, title_key, text, thumb_url, preview_url, landing_url, page_url,
        media_json, regions_json, first_seen, last_seen, days_running, impressions, impressions_label, impressions_kind, extra_json, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const delAdv = db.prepare('DELETE FROM ad_creatives WHERE source = ? AND advertiser_id = ?');
      const perSource = {};
      db.exec('BEGIN');
      try {
        for (const r of results) {
          if (r.error) continue;
          if (r.raw?.state) setState(db, r.raw.state.key, r.raw.state.value);
          if (!r.items.length) continue;
          for (const id of r.raw?.covered ?? []) delAdv.run(r.source.id, id);
          for (const c of r.items) {
            ins.run(c.id, c.source, c.type, c.advertiser, nameKey(c.advertiser), c.advertiser_id ?? null, c.game ?? '', nameKey(c.game), c.text ?? '',
              c.thumb_url ?? '', c.preview_url ?? '', c.landing_url ?? '', c.page_url ?? '', JSON.stringify(c.media ?? []), JSON.stringify(c.regions ?? []),
              c.first_seen ?? null, c.last_seen ?? null, c.days_running ?? null, c.impressions ?? null, c.impressions_label ?? '', c.impressions_kind ?? '',
              JSON.stringify(c.extra ?? {}), nowIso);
          }
          perSource[r.source.id] = r.items.length;
        }
        db.prepare('DELETE FROM ad_creatives WHERE fetched_at < ?').run(daysAgo(RETENTION_DAYS));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      // Per-publisher lines as the sources wrote them; a source that threw shows as one error line.
      const report = results.flatMap(r => r.error ? [{ source: r.source.label, count: 0, error: r.error }] : r.raw.report);
      return { report, count: results.reduce((n, r) => n + r.items.length, 0), errors: report.filter(x => x.error).length, perSource };
    },
  },

  metricsOf: () => [], // creatives live in ad_creatives, not game_metrics

  routes: [
    { method: 'GET', path: /^\/api\/ads$/, handler: ctx => ctx.json(listAds(ctx.searchParams, ctx.platform.sources)) },
    { method: 'GET', path: /^\/api\/ads\/advertisers$/, handler: ctx => ctx.json(listAdvertisers(ctx.searchParams)) },
    { method: 'GET', path: /^\/api\/ads\/sources$/, handler: ctx => ctx.json({ sources: listSources(ctx.platform.sources) }) },
    {
      method: 'GET', path: /^\/api\/ads\/([^/]+)$/, handler: ctx => {
        const a = getAd(decodeURIComponent(ctx.match[1]));
        return a ? ctx.json(a) : ctx.json({ error: 'Không tìm thấy mẫu quảng cáo' }, 404);
      },
    },
  ],

  counts: () => ({}),
};

export default ads;
