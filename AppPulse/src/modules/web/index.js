// Web Game platform: GameDistribution, FreeToGame, itch.io (see ./sources). Owns the web_games table.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { getWebGame, listWebGames } from './repo.js';

const web = {
  id: 'web',
  label: 'Web Game',
  order: 30,
  api: 'webgames',
  ui: { script: './webgames-ui.js', init: 'initWebGames' },

  migrate(db) {
    db.exec(`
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
    `);
  },

  sync: {
    label: 'Đồng bộ Web Game (GameDistribution · FreeToGame · itch.io)',
    // Replace only the rows of sources that answered: a failed portal keeps yesterday's games.
    save(results) {
      const nowIso = new Date().toISOString();
      const del = db.prepare('DELETE FROM web_games WHERE source = ?');
      const ins = db.prepare(`
        INSERT OR REPLACE INTO web_games (
          id, source, title, developer, genre, platform, thumbnail, play_url, store_url,
          released, rank, tags_json, screenshots_json, description, mobiles_json, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)
      `);
      for (const r of results) {
        if (r.error || !r.items.length) continue;
        del.run(r.source.id);
        for (const g of r.items) {
          ins.run(g.id, g.source, g.title, g.developer, g.genre, g.platform, g.thumbnail, g.play_url, g.store_url,
            g.released, g.rank, JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso);
        }
      }
      return { report: results.map(r => ({ source: r.source.label, count: r.items.length, error: r.error })) };
    },
  },

  metricsOf: g => [{ game_id: g.id, metric: 'rank', value: g.rank, kind: 'rank' }],

  routes: [
    { method: 'GET', path: /^\/api\/webgames$/, handler: ctx => ctx.json(listWebGames(ctx.searchParams, web.sources.map(s => s.id))) },
    {
      method: 'GET', path: /^\/api\/webgames\/([^/]+)$/, handler: ctx => {
        const g = getWebGame(decodeURIComponent(ctx.match[1]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy Web Game' }, 404);
      },
    },
  ],

  listItems() {
    return db.prepare('SELECT * FROM web_games').all().map(r => listItem({
      store: 'web',
      id: r.id,
      href: `#web=${encodeURIComponent(r.id)}`,
      title: r.title,
      developer: r.developer || r.source || 'Web Game',
      icon: r.thumbnail || '',
      genre: r.genre || 'Web Game',
      tags: parseJson(r.tags_json, []),
      released: r.released || null,
    }));
  },

  counts: () => ({ web: db.prepare('SELECT COUNT(*) AS n FROM web_games').get().n }),

  linkMobile({ matchTitle }) {
    const upd = db.prepare('UPDATE web_games SET mobiles_json = ? WHERE id = ?');
    for (const g of db.prepare('SELECT id, title FROM web_games').all()) {
      const matched = matchTitle(g.title).map(a => ({ store: a.store, id: a.id, title: a.title }));
      if (matched.length) upd.run(JSON.stringify(matched.slice(0, 2)), g.id);
    }
  },
};

export default web;
