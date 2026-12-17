// Steam platform: one source per upstream (see ./sources). Owns steam_games (one row per appid, merged from every source) and
// steam_lists (which chart/list holds which app at which rank). Numbers with their source go to the shared games + game_metrics,
// game_id = appid, so every source merges exactly. Sources flagged `bulk` (tens of thousands of apps) skip the shared games row.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { saveGeneric } from '../../core/generic.js';
import { steamImg } from './util.js';
import { getSteamGame, listSteam, listSteamTab, listSteamTop, steamRef } from './repo.js';

// Columns added after the first release; ALTER only when missing so an old database upgrades in place.
const ADDED = {
  genre: 'TEXT', publisher: 'TEXT', base_price: 'REAL', discount_pct: 'INTEGER', positive: 'INTEGER', negative: 'INTEGER',
  playtime_avg: 'INTEGER', copies_est: 'INTEGER', copies_src: 'TEXT', revenue_sales_est: 'INTEGER', revenue_src: 'TEXT',
  ccu_src: 'TEXT', details_at: 'TEXT', synced_at: 'TEXT',
  last_update: 'TEXT', last_update_title: 'TEXT', last_update_url: 'TEXT', news_at: 'TEXT', // steam-news: newest patch post (date, title, link) + when it was checked
};
// When several sources report a figure that fills one column, the earlier source in the list wins (any source fills an empty one).
const PRIORITY = {
  ccu: ['steam-ccu', 'steam-charts', 'steamspy', 'steamspy-all'],
  copies: ['gamalytic', 'markan', 'gamedata'],
  revenue: ['gamedata', 'markan'],
};
const wins = (group, src, current) => !current || PRIORITY[group].indexOf(src) <= (PRIORITY[group].includes(current) ? PRIORITY[group].indexOf(current) : 99);
let listCache = { key: '', items: [] };

const steam = {
  id: 'steam',
  label: 'Steam',
  order: 20,
  api: 'steam',
  ui: { script: './steam-ui.js', init: 'initSteam' },
  // Which source the compare table lists first when several report the same metric on one day.
  sourcePriority: ['steam-ccu', 'steam-charts', 'steam-store', 'steamspy', 'steamspy-all', 'steam-details', 'gamalytic', 'gamedata', 'markan'],
  // Names of the metrics (band metrics are named by their base: <base>_min / <base>_max).
  metricLabels: {
    ccu_live: 'Người chơi đang online (live)', ccu_peak: 'CCU đỉnh trong ngày', rank_most_played: 'Hạng Most Played (CCU đỉnh)', rank_ccu_live: 'Hạng người chơi online (live)',
    rank_top_sellers: 'Hạng Top Sellers (Steam Store)', rank_new_trending: 'Hạng New & Trending (Steam Store)',
    rank_spy_2weeks: 'Hạng SteamSpy 2 tuần', rank_spy_forever: 'Hạng SteamSpy all-time', rank_spy_owned: 'Hạng SteamSpy lượt sở hữu',
    price: 'Giá (USD)', price_base: 'Giá gốc (USD)', discount_pct: 'Giảm giá (%)',
    owners: 'Lượt sở hữu (ước lượng)', reviews_positive: 'Đánh giá tích cực', reviews_negative: 'Đánh giá tiêu cực',
    reviews_total: 'Số đánh giá', reviews_pct_positive: 'Tỷ lệ đánh giá tích cực (%)',
    playtime_avg: 'Thời gian chơi trung bình (phút, ước lượng)', playtime_median: 'Thời gian chơi trung vị (phút, ước lượng)',
    copies_sold: 'Số bản bán (ước lượng)', revenue: 'Doanh thu gộp (ước lượng)', revenue_net: 'Doanh thu ròng (ước lượng)',
  },

  migrate(db) {
    db.exec(`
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
      -- Which list holds which app at which rank (a list is replaced whole when its source answered).
      CREATE TABLE IF NOT EXISTS steam_lists (
        list TEXT NOT NULL,
        id TEXT NOT NULL,
        rank INTEGER NOT NULL,
        PRIMARY KEY (list, id)
      );
      -- Module-owned crawl cursors (SteamSpy catalog pages): written by save() only when the source answered.
      CREATE TABLE IF NOT EXISTS steam_state (key TEXT PRIMARY KEY, value TEXT);
    `);
    const have = new Set(db.prepare('PRAGMA table_info(steam_games)').all().map(c => c.name));
    for (const [col, type] of Object.entries(ADDED)) if (!have.has(col)) db.exec(`ALTER TABLE steam_games ADD COLUMN ${col} ${type}`);
    db.exec(`
      CREATE INDEX IF NOT EXISTS steam_lists_rank ON steam_lists (list, rank);
      CREATE INDEX IF NOT EXISTS steam_games_ccu ON steam_games (ccu DESC);
      CREATE INDEX IF NOT EXISTS steam_games_owners ON steam_games (owners_est DESC);
      CREATE INDEX IF NOT EXISTS steam_games_copies ON steam_games (copies_est DESC);
      CREATE INDEX IF NOT EXISTS steam_games_revenue_sales ON steam_games (revenue_sales_est DESC);
      CREATE INDEX IF NOT EXISTS steam_games_title ON steam_games (title COLLATE NOCASE);
    `);
  },

  sync: {
    label: 'Đồng bộ Steam (Steam Charts · Steam CCU · Steam Store · SteamSpy · Gamalytic · gamedata.live · Markan)',
    // Upsert only (a failed source leaves the stored rows alone, as the old sync never deleted either); a list is replaced whole
    // by a source that answered it; reference sources (not `bulk`) also fill the shared games table for the compare links.
    save(results, ctx) {
      const day = new Date().toLocaleDateString('en-CA'), now = new Date().toISOString();
      const errors = [];
      const ok = results.filter(r => { if (r.error) errors.push(r.error); return !r.error; });
      const ins = db.prepare('INSERT OR IGNORE INTO steam_games (id, title, developer) VALUES (?, ?, ?)');
      const cur = db.prepare('SELECT ccu_src, copies_src, revenue_src, ranks_json FROM steam_games WHERE id = ?');
      const upd = db.prepare(`UPDATE steam_games SET
        title = COALESCE(?, title), developer = COALESCE(?, developer), publisher = COALESCE(?, publisher), genre = COALESCE(?, genre),
        released = COALESCE(?, released), price = COALESCE(?, price), base_price = COALESCE(?, base_price), discount_pct = COALESCE(?, discount_pct),
        review_summary = COALESCE(?, review_summary), review_tone = COALESCE(?, review_tone), review_count = COALESCE(?, review_count),
        positive = COALESCE(?, positive), negative = COALESCE(?, negative), tags_json = COALESCE(?, tags_json),
        owners_est = COALESCE(?, owners_est), playtime_avg = COALESCE(?, playtime_avg), details_at = COALESCE(?, details_at),
        ranks_json = COALESCE(?, ranks_json), last_update = COALESCE(?, last_update), last_update_title = COALESCE(?, last_update_title),
        last_update_url = COALESCE(?, last_update_url), news_at = COALESCE(?, news_at), synced_at = ? WHERE id = ?`);
      const setCcu = db.prepare('UPDATE steam_games SET ccu = ?, ccu_src = ? WHERE id = ?');
      const setCopies = db.prepare('UPDATE steam_games SET copies_est = ?, copies_src = ? WHERE id = ?');
      const setRevenue = db.prepare('UPDATE steam_games SET revenue_sales_est = ?, revenue_src = ? WHERE id = ?');
      const clearList = db.prepare('DELETE FROM steam_lists WHERE list = ?');
      const putList = db.prepare('INSERT OR IGNORE INTO steam_lists (list, id, rank) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM steam_games WHERE id = ?)');
      const putState = db.prepare('INSERT OR REPLACE INTO steam_state (key, value) VALUES (?, ?)');
      const clean = v => (v == null || v === '' ? null : v);
      let apps = 0, lists = 0, charts = 0;
      db.exec('BEGIN');
      try {
        for (const r of ok) {
          const src = r.source.id;
          for (const s of r.items) {
            const known = cur.get(s.id);
            if (!known) {
              if (!s.title) continue; // nothing is stored for an app whose name no source gave
              ins.run(s.id, s.title, s.developer ?? ''); // images are derived from the id when read: 100k+ rows must not store 4 URLs each
            }
            const row = known ?? cur.get(s.id);
            let ranks = null;
            if (s.ranks?.length) {
              const old = parseJson(row.ranks_json, []).filter(x => !s.ranks.some(n => n.chart === x.chart));
              ranks = JSON.stringify([...old, ...s.ranks]);
            }
            upd.run(clean(s.title), clean(s.developer), clean(s.publisher), clean(s.genre), clean(s.released), s.price ?? null, s.base_price ?? null, s.discount_pct ?? null,
              clean(s.review_summary), clean(s.review_tone), s.review_count ?? null, s.positive ?? null, s.negative ?? null,
              s.tags?.length ? JSON.stringify(s.tags) : null, s.owners_est ?? null, s.playtime_avg ?? null, s.details_at ?? null, ranks,
              s.last_update ?? null, s.last_update_title ?? null, s.last_update_url ?? null, s.news_at ?? null, now, s.id);
            if (s.ccu != null && wins('ccu', src, row.ccu_src)) setCcu.run(s.ccu, src, s.id);
            if (s.copies_est != null && wins('copies', src, row.copies_src)) setCopies.run(s.copies_est, src, s.id);
            if (s.revenue_sales_est != null && wins('revenue', src, row.revenue_src)) setRevenue.run(s.revenue_sales_est, src, s.id);
            apps++;
          }
          for (const [list, ids] of Object.entries(r.raw?.lists ?? {})) {
            if (!ids.length) continue; // an empty chart is a failed read, not a chart with no games
            clearList.run(list);
            ids.forEach((id, i) => putList.run(list, id, i + 1, id));
            lists++; if (list.startsWith('charts-')) charts++;
          }
          for (const [k, v] of Object.entries(r.raw?.state ?? {})) putState.run(k, String(v));
        }
        // The old "revenue_est" (kept for the first list): owners x price x 0.65, or CCU x 450 for a free game; only rows touched now.
        db.prepare(`UPDATE steam_games SET revenue_est = CASE WHEN price > 0 THEN CAST(ROUND(owners_est * price * 0.65) AS INTEGER) ELSE CAST(ROUND(ccu * 450) AS INTEGER) END
          WHERE synced_at = ? AND (owners_est > 0 OR ccu > 0)`).run(now);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      // Slow-changing figures of the big sources are stored only when they differ from the newest stored value.
      for (const r of ok) if (r.source.sparse) r.metrics = unchanged(r.source, r.metrics);
      // Reference rows for the compare drawer (links per source); bulk sources would add 100k+ rows nobody reads.
      const small = ok.filter(r => !r.source.bulk).map(r => ({ ...r, items: r.items.filter(i => i.title).map(i => ({ id: i.id, title: i.title, developer: i.developer, genre: i.genre, released: i.released, icon: i.capsule, extra: { links: i.links ?? {} } })) }));
      if (small.length) saveGeneric(small, ctx ?? { platform: steam });
      return {
        report: results.map(r => ({ source: r.source.label, count: r.items.length, error: r.error, ...(r.raw?.note ? { note: r.raw.note } : {}) })),
        result: { day, countries: ['us'], lists, charts, apps, errors },
        count: apps,
        errors: errors.length,
      };
    },
  },

  // Sources return their own metric rows (game_id = appid): nothing is derived from the item here.
  metricsOf: () => [],

  routes: [
    // `tab` (even empty) selects the paged per-list view; without it the original response is kept (the snapshot test pins it).
    { method: 'GET', path: /^\/api\/steam$/, handler: ctx => ctx.json(ctx.searchParams.has('tab') ? listSteamTab(ctx.searchParams, steam) : listSteam(ctx.searchParams)) },
    { method: 'GET', path: /^\/api\/steam\/top$/, handler: ctx => ctx.json(listSteamTop(ctx.searchParams, steam)) },
    // Per-source numbers and links of one app; 200 with { id: null } for an unknown app (a 404 would log a console error).
    { method: 'GET', path: /^\/api\/steam\/ref\/([^/]+)$/, handler: ctx => ctx.json(steamRef(steam, decodeURIComponent(ctx.match[1]))) },
    {
      method: 'GET', path: /^\/api\/steam\/([^/]+)$/, handler: async ctx => {
        const g = await getSteamGame(decodeURIComponent(ctx.match[1]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy game Steam' }, 404);
      },
    },
  ],

  // Memoized per table state: building 100k+ list items on every /api/apps call is the cost this avoids.
  // shortcut: one entry keyed by row count + newest synced_at; upgrade if rows are ever edited without a sync.
  listItems() {
    const v = db.prepare('SELECT COUNT(*) AS n, MAX(synced_at) AS t FROM steam_games').get();
    const key = `${v.n}|${v.t}`;
    if (listCache.key === key) return listCache.items;
    const items = db.prepare('SELECT id, title, developer, capsule, hero, released, last_update, price, review_count, owners_est, revenue_est, tags_json, ranks_json FROM steam_games').all().map(r => {
      const tags = parseJson(r.tags_json, []);
      const ranks = parseJson(r.ranks_json, []);
      return listItem({
        store: 'steam',
        id: r.id,
        href: `#steam=${encodeURIComponent(r.id)}`,
        title: r.title,
        developer: r.developer || 'Steam',
        icon: r.capsule || r.hero || steamImg(r.id),
        genre: tags.slice(0, 2).join(' · ') || 'Steam',
        tags,
        countries: [...new Set(ranks.map(rk => (rk.country ?? '').toLowerCase()).filter(Boolean))],
        released: r.released || null,
        updated: r.last_update || null,
        installs: r.owners_est || null,
        downloads_lifetime: r.owners_est || null,
        revenue_lifetime: r.revenue_est || null,
        reviews: r.review_count || null,
        price: r.price ?? 0,
      });
    });
    listCache = { key, items };
    return items;
  },

  counts: () => ({ steam: db.prepare('SELECT COUNT(*) AS n FROM steam_games').get().n }),

  // runRealSync --clear-mock: drop the seeded demo rows (mock screenshots) so only real Steam data remains.
  clearMock() {
    db.exec("DELETE FROM steam_games WHERE capsule LIKE '/media/shot/%'");
  },

  // Only apps with a signal are matched against mobile titles: the catalog holds 100k+ apps nobody compares.
  linkMobile({ matchTitle }) {
    const upd = db.prepare('UPDATE steam_games SET mobiles_json = ? WHERE id = ?');
    const rows = db.prepare('SELECT id, title FROM steam_games WHERE id IN (SELECT id FROM steam_lists) OR ccu >= 100 OR owners_est >= 500000 OR copies_est >= 500000').all();
    for (const g of rows) {
      const matched = matchTitle(g.title).map(a => ({ store: a.store, id: a.id, title: a.title }));
      if (matched.length) upd.run(JSON.stringify(matched.slice(0, 2)), g.id);
    }
  },
};

/** Metrics of `source.sparse` kinds dropped when equal to the newest value stored for (game, source, metric); the rest pass. */
function unchanged(source, metrics) {
  const slow = new Set(source.sparse);
  if (!metrics.some(m => slow.has(m.metric))) return metrics;
  const last = new Map();
  for (const r of db.prepare("SELECT game_id, metric, value FROM game_metrics WHERE platform = 'steam' AND source = ? ORDER BY day").all(source.id)) last.set(`${r.game_id}|${r.metric}`, r.value);
  return metrics.filter(m => !slow.has(m.metric) || last.get(`${m.game_id}|${m.metric}`) !== Number(m.value));
}

export default steam;
