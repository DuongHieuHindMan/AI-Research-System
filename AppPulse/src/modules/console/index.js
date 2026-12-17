// Console platform: PlayStation, Xbox, Nintendo Switch (see ./sources). Owns the console_games table (store listings);
// sources flagged `shared: true` are reference data (player estimates, published sales, official rank lists) kept in
// the shared games + game_metrics tables, keyed by titleKey(title) so one game merges across sources.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { saveGeneric } from '../../core/generic.js';
import { getConsoleGame, listConsoleGames, listPlayers, refDetail, storeEstimates } from './repo.js';

const SUB_NAME = { ps: 'PlayStation', xbox: 'Xbox', switch: 'Switch' };
let listCache = { key: '', items: [] };
const PS_LIST = { ps5: 'PS5', ps4: 'PS4', psvr2: 'PS VR2', f2p: 'Free-to-Play' };

export default {
  id: 'console',
  label: 'Console',
  order: 40,
  api: 'console',
  ui: { script: './console-ui.js', init: 'initConsole' },
  // Which source the lists show when several report one metric on the same day with the same kind.
  sourcePriority: ['nintendo-ir', 'psblog', 'xbox-mostplayed', 'nintendo-us', 'gamedata', 'rawg'],
  // Names of the reference metrics (band metrics are named by their base: <base>_min / <base>_max).
  metricLabels: {
    ...Object.fromEntries(Object.entries(SUB_NAME).flatMap(([sub, name]) => [
      [`players_now_${sub}`, `Đang chơi trên ${name} (ước lượng)`], [`rank_gamedata_${sub}`, `Hạng người chơi ${name} (gamedata.live)`],
    ])),
    players_now_all: 'Đang chơi trên mọi nền tảng (ước lượng)', change_7d_pct: 'Thay đổi 7 ngày (%)',
    steam_ccu: 'Đang chơi trên Steam', players_all_devices: 'Đang chơi trên mọi thiết bị (Fortnite công bố)',
    twitch_viewers: 'Người xem Twitch (tín hiệu xu hướng, không phải số người chơi)',
    copies_sold: 'Số bản bán (ước lượng của bên phân tích)', copies_sold_steam: 'Số bản bán trên Steam (ước lượng)',
    units_sold: 'Số bản bán trọn đời (Nintendo công bố)',
    rank_eshop_us: 'Hạng phổ biến eShop Mỹ', rank_eshop_us_trending: 'Hạng xu hướng eShop Mỹ', price_eshop_us: 'Giá eShop Mỹ (USD)',
    rank_xbox_most_played: 'Hạng Most played trên Xbox', metacritic: 'Metacritic',
    ...Object.fromEntries(Object.entries(PS_LIST).flatMap(([k, name]) => [
      [`rank_psstore_${k}_us`, `Hạng tải PS Store ${name} (Mỹ/Canada)`], [`rank_psstore_${k}_eu`, `Hạng tải PS Store ${name} (châu Âu)`],
    ])),
  },

  migrate(db) {
    db.exec(`
  -- Module-owned crawl cursors (PS release dates): written by save() only when the source answered.
  CREATE TABLE IF NOT EXISTS console_state (key TEXT PRIMARY KEY, value TEXT);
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
  CREATE INDEX IF NOT EXISTS idx_console_games_rank ON console_games (platform, rank);
    `);
  },

  sync: {
    label: 'Đồng bộ Console (PlayStation · Xbox · Nintendo Switch · số liệu tham khảo)',
    // Store sources: replace only the sub-platforms whose source answered (a failed store keeps its previous rows).
    // Reference sources (`shared`): upserted into games; the runner then writes their metrics to game_metrics.
    save(results, ctx) {
      const nowIso = new Date().toISOString();
      const del = db.prepare('DELETE FROM console_games WHERE platform = ?');
      const putState = db.prepare('INSERT OR REPLACE INTO console_state (key, value) VALUES (?, ?)');
      const ins = db.prepare(`
        INSERT OR REPLACE INTO console_games (
          platform, id, title, publisher, genre, sub_platforms_json, cover, hero, released,
          price, base_price, discount_pct, currency, score, ratings, rank, chart, store_url,
          tags_json, screenshots_json, description, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of results) {
        if (r.source.shared || r.error || !r.items.length) continue;
        for (const p of new Set(r.items.map(g => g.platform))) del.run(p);
        for (const [k, v] of Object.entries(r.raw?.state ?? {})) putState.run(k, String(v));
        for (const g of r.items) {
          ins.run(
            g.platform, g.id, g.title, g.publisher, g.genre, JSON.stringify(g.sub_platforms), g.cover, g.hero, g.released,
            g.price, g.base_price, g.discount_pct, g.currency, g.score, g.ratings, g.rank, g.chart, g.store_url,
            JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso
          );
        }
      }
      const shared = results.filter(r => r.source.shared);
      if (shared.length) saveGeneric(shared, ctx);
      return { report: results.map(r => ({ platform: r.source.label, count: r.items.length, error: r.error, ...(r.raw?.note ? { note: r.raw.note } : {}) })) };
    },
  },

  metricsOf(g, source) {
    if (source?.shared) return []; // reference sources return their own metric rows
    const id = `${g.platform}:${g.id}`;
    return [
      ['rank', g.rank, 'rank'], ['price', g.price, 'exact'], ['base_price', g.base_price, 'exact'],
      ['discount_pct', g.discount_pct, 'exact'], ['score', g.score, 'exact'], ['ratings', g.ratings, 'exact'],
    ].filter(m => m[1] != null).map(([metric, value, kind]) => ({ game_id: id, metric, value, kind }));
  },

  routes: [
    { method: 'GET', path: /^\/api\/console$/, handler: ctx => ctx.json(listConsoleGames(ctx.searchParams)) },
    // Reference data (games + game_metrics): top by estimated players, the estimate of each store row, one game's sources.
    { method: 'GET', path: /^\/api\/console\/players$/, handler: ctx => ctx.json(listPlayers(ctx.platform, ctx.searchParams)) },
    { method: 'GET', path: /^\/api\/console\/estimates$/, handler: ctx => ctx.json(storeEstimates(ctx.platform)) },
    {
      // 200 with { id: null } for a game no reference source knows: a 404 here would log an error for most store rows.
      method: 'GET', path: /^\/api\/console\/ref$/, handler: ctx => ctx.json(refDetail(ctx.platform, ctx.searchParams)),
    },
    {
      method: 'GET', path: /^\/api\/console\/(ps|xbox|nintendo)\/([^/]+)$/, handler: ctx => {
        const g = getConsoleGame(ctx.match[1], decodeURIComponent(ctx.match[2]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy game Console' }, 404);
      },
    },
  ],

  // Memoized per table state: building ~30k list items (JSON-parsing tags) on every /api/apps call cost 200+ ms.
  // shortcut: one entry keyed by row count + newest synced_at; upgrade if rows are ever edited without a sync.
  listItems() {
    const v = db.prepare('SELECT COUNT(*) AS n, MAX(synced_at) AS t FROM console_games').get();
    const key = `${v.n}|${v.t}`;
    if (listCache.key === key) return listCache.items;
    const items = db.prepare('SELECT * FROM console_games').all().map(r => {
      const store = r.platform === 'ps' || r.platform === 'xbox' || r.platform === 'nintendo' ? r.platform : 'console';
      return listItem({
        store,
        id: r.id,
        href: `#console=${r.platform}:${encodeURIComponent(r.id)}`,
        title: r.title,
        developer: r.publisher || 'Console',
        icon: r.cover || r.hero || '',
        genre: r.genre || 'Console',
        tags: parseJson(r.tags_json, []),
        released: r.released || null,
        score: r.score ?? null,
        ratings: r.ratings ?? null,
        price: r.price ?? 0,
      });
    });
    listCache = { key, items };
    return items;
  },

  counts: () => ({ console: db.prepare('SELECT COUNT(*) AS n FROM console_games').get().n }),
};
