// Web Game platform: one source per portal (see ./sources). Owns the web_games table: one row per game listing on a
// site (`source` is the site id). Numbers go to the shared games + game_metrics, keyed by titleKey(title), so the
// same game on several sites merges there (the "So sánh nguồn" table) while web_games keeps each site's own row.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { saveGeneric } from '../../core/generic.js';
import { getWebGame, listWebGames, listTop, listWebSite, webRef } from './repo.js';
import { titleKey } from './util.js';

// Columns added after the first release; ALTER only when missing so an old database upgrades in place.
const ADDED = { title_key: 'TEXT', plays: 'INTEGER', votes: 'INTEGER', rating: 'REAL', updated: 'TEXT', gain_30d: 'INTEGER' };

// The original response counts only the three first portals; the snapshot test pins it.
const LEGACY_SOURCES = ['gamedistribution', 'freetogame', 'itch'];

const web = {
  id: 'web',
  label: 'Web Game',
  order: 30,
  api: 'webgames',
  ui: { script: './webgames-ui.js', init: 'initWebGames' },
  sourcePriority: ['crazygames', 'poki', 'gamepix', 'game-analytics', 'armorgames', 'yt-playables'],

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
    const have = new Set(db.prepare('PRAGMA table_info(web_games)').all().map(c => c.name));
    for (const [col, type] of Object.entries(ADDED)) if (!have.has(col)) db.exec(`ALTER TABLE web_games ADD COLUMN ${col} ${type}`);
    db.exec(`
      CREATE INDEX IF NOT EXISTS web_games_site_rank ON web_games (source, rank);
      CREATE INDEX IF NOT EXISTS web_games_key ON web_games (title_key);
      CREATE INDEX IF NOT EXISTS web_games_title ON web_games (title COLLATE NOCASE);
    `);
    const upd = db.prepare('UPDATE web_games SET title_key = ? WHERE id = ?');
    for (const r of db.prepare('SELECT id, title FROM web_games WHERE title_key IS NULL').all()) upd.run(titleKey(r.title) || '', r.id);
  },

  sync: {
    label: 'Đồng bộ Web Game (GameDistribution · CrazyGames · Poki · GamePix · itch.io · …)',
    // Replace only the rows of sources that answered: a failed portal keeps yesterday's games. A source that came back
    // with under half of its stored rows (a rate-limit cut the crawl short) is merged in instead of replacing them.
    save(results, ctx) {
      const nowIso = new Date().toISOString();
      const count = db.prepare('SELECT COUNT(*) AS n FROM web_games WHERE source = ?');
      const del = db.prepare('DELETE FROM web_games WHERE source = ?');
      const ins = db.prepare(`
        INSERT OR REPLACE INTO web_games (
          id, source, title, developer, genre, platform, thumbnail, play_url, store_url, released, rank,
          tags_json, screenshots_json, description, mobiles_json, synced_at, title_key, plays, votes, rating, updated, gain_30d
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)
      `);
      const ok = results.filter(r => !r.error && r.items.length);
      const shared = [];
      db.exec('BEGIN');
      try {
        for (const r of ok) {
          if (r.items.length >= count.get(r.source.id).n / 2) del.run(r.source.id);
          const keys = new Set();
          const forShared = [];
          for (const g of r.items) {
            const key = titleKey(g.title);
            const st = g.stats ?? {};
            ins.run(g.id, g.source, g.title, g.developer, g.genre, g.platform, g.thumbnail, g.play_url, g.store_url,
              g.released, g.rank, JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso, key,
              st.plays?.[0] ?? null, st.votes?.[0] ?? null, st.rating?.[0] ?? st.quality?.[0] ?? null, g.updated ?? null, st.plays_30d?.[0] ?? st.votes_30d?.[0] ?? null);
            // one shared row per title and site: a second listing with the same title must not overwrite its numbers
            g.skipShared = !key || keys.has(key);
            if (g.skipShared) continue;
            keys.add(key);
            forShared.push({
              id: key, title: g.title, developer: g.developer || null, genre: g.genre || null, released: g.released,
              url: g.store_url || g.play_url || null, icon: g.thumbnail || null,
              extra: { links: { [r.source.id]: g.store_url || g.play_url } },
            });
          }
          shared.push({ source: r.source, error: null, items: forShared });
        }
        saveGeneric(shared, ctx ?? { platform: web });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { report: results.map(r => ({ source: r.source.label, count: r.items.length, error: r.error })) };
    },
  },

  // Numbers of one listing, filed under the shared game id (titleKey). The rank of a catalog that is not a chart is skipped.
  metricsOf(g) {
    if (g.skipShared) return [];
    const id = titleKey(g.title);
    const out = Object.entries(g.stats ?? {}).map(([metric, [value, kind]]) => ({ game_id: id, metric, value, kind }));
    if (g.ranked !== false) out.push({ game_id: id, metric: 'rank', value: g.rank, kind: 'rank' });
    return out;
  },

  routes: [
    {
      method: 'GET', path: /^\/api\/webgames$/,
      // `site` (even empty) selects the paged per-site listing; without it the original response is kept.
      handler: ctx => ctx.json(ctx.searchParams.has('site') ? listWebSite(ctx.searchParams, web.sources) : listWebGames(ctx.searchParams, LEGACY_SOURCES)),
    },
    { method: 'GET', path: /^\/api\/webgames\/top$/, handler: ctx => ctx.json(listTop(ctx.platform, ctx.searchParams)) },
    // Same game on other sites + every metric by source; 200 with { id: null } when the title has no shared row.
    { method: 'GET', path: /^\/api\/webgames\/ref\/([^/]+)$/, handler: ctx => ctx.json(webRef(ctx.platform, decodeURIComponent(ctx.match[1]))) },
    {
      method: 'GET', path: /^\/api\/webgames\/([^/]+)$/, handler: ctx => {
        const g = getWebGame(decodeURIComponent(ctx.match[1]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy Web Game' }, 404);
      },
    },
  ],

  // One row per game across sites (the listing with the best rank), so "Tất cả game" does not repeat a title per portal.
  listItems() {
    return db.prepare('SELECT *, MIN(rank) FROM web_games GROUP BY COALESCE(NULLIF(title_key, \'\'), id) ORDER BY rowid').all().map(r => listItem({
      store: 'web',
      id: r.id,
      href: `#web=${encodeURIComponent(r.id)}`,
      title: r.title,
      developer: r.developer || r.source || 'Web Game',
      icon: r.thumbnail || '',
      genre: r.genre || 'Web Game',
      tags: parseJson(r.tags_json, []),
      released: r.released || null,
      ratings: r.votes ?? null,
    }));
  },

  counts: () => ({ web: db.prepare('SELECT COUNT(*) AS n FROM web_games').get().n }),

  // One lookup per distinct title (a game listed on five portals is matched once).
  linkMobile({ matchTitle }) {
    const upd = db.prepare('UPDATE web_games SET mobiles_json = ? WHERE title_key = ?');
    const updId = db.prepare('UPDATE web_games SET mobiles_json = ? WHERE id = ?');
    for (const g of db.prepare("SELECT id, title, title_key FROM web_games GROUP BY COALESCE(NULLIF(title_key, ''), id)").all()) {
      const matched = matchTitle(g.title).map(a => ({ store: a.store, id: a.id, title: a.title }));
      if (!matched.length) continue;
      const json = JSON.stringify(matched.slice(0, 2));
      if (g.title_key) upd.run(json, g.title_key); else updId.run(json, g.id);
    }
  },
};

export default web;
