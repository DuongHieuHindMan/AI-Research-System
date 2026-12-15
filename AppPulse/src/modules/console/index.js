// Console platform: PlayStation, Xbox, Nintendo Switch (see ./sources). Owns the console_games table.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { getConsoleGame, listConsoleGames } from './repo.js';

export default {
  id: 'console',
  label: 'Console',
  order: 40,
  api: 'console',
  ui: { script: './console-ui.js', init: 'initConsole' },

  migrate(db) {
    db.exec(`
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
    `);
  },

  sync: {
    label: 'Đồng bộ Console (PlayStation · Xbox · Nintendo Switch)',
    // Replace only the sub-platforms whose source answered: a failed store keeps its previous rows.
    save(results) {
      const nowIso = new Date().toISOString();
      const del = db.prepare('DELETE FROM console_games WHERE platform = ?');
      const ins = db.prepare(`
        INSERT OR REPLACE INTO console_games (
          platform, id, title, publisher, genre, sub_platforms_json, cover, hero, released,
          price, base_price, discount_pct, currency, score, ratings, rank, chart, store_url,
          tags_json, screenshots_json, description, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of results) {
        if (r.error || !r.items.length) continue;
        for (const p of new Set(r.items.map(g => g.platform))) del.run(p);
        for (const g of r.items) {
          ins.run(
            g.platform, g.id, g.title, g.publisher, g.genre, JSON.stringify(g.sub_platforms), g.cover, g.hero, g.released,
            g.price, g.base_price, g.discount_pct, g.currency, g.score, g.ratings, g.rank, g.chart, g.store_url,
            JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso
          );
        }
      }
      return { report: results.map(r => ({ platform: r.source.label, count: r.items.length, error: r.error })) };
    },
  },

  metricsOf(g) {
    const id = `${g.platform}:${g.id}`;
    return [
      ['rank', g.rank, 'rank'], ['price', g.price, 'exact'], ['base_price', g.base_price, 'exact'],
      ['discount_pct', g.discount_pct, 'exact'], ['score', g.score, 'exact'], ['ratings', g.ratings, 'exact'],
    ].filter(m => m[1] != null).map(([metric, value, kind]) => ({ game_id: id, metric, value, kind }));
  },

  routes: [
    { method: 'GET', path: /^\/api\/console$/, handler: ctx => ctx.json(listConsoleGames(ctx.searchParams)) },
    {
      method: 'GET', path: /^\/api\/console\/(ps|xbox|nintendo)\/([^/]+)$/, handler: ctx => {
        const g = getConsoleGame(ctx.match[1], decodeURIComponent(ctx.match[2]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy game Console' }, 404);
      },
    },
  ],

  listItems() {
    return db.prepare('SELECT * FROM console_games').all().map(r => {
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
  },

  counts: () => ({ console: db.prepare('SELECT COUNT(*) AS n FROM console_games').get().n }),
};
