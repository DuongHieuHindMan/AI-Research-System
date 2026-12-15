// Steam platform: SteamSpy + Steam Charts (see ./sources). Owns the steam_games table.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { getSteamGame, listSteam } from './repo.js';

const steam = {
  id: 'steam',
  label: 'Steam',
  order: 20,
  api: 'steam',
  ui: { script: './steam-ui.js', init: 'initSteam' },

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
    `);
  },

  sync: {
    label: 'Đồng bộ Steam (SteamDB · SteamSpy · Steam Charts)',
    // Upsert only; a failed or empty source leaves the stored rows alone (the old sync never deleted either).
    save(results) {
      const day = new Date().toLocaleDateString('en-CA');
      const ins = db.prepare(`
        INSERT OR REPLACE INTO steam_games (
          id, title, developer, list_type, capsule, hero, released, price,
          review_summary, review_tone, review_count, tags_json, ccu, owners_est, revenue_est,
          mobiles_json, ranks_json, screenshots_json, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const errors = [];
      let apps = 0;
      for (const r of results) {
        if (r.error) { errors.push(r.error); continue; }
        for (const s of r.items) {
          ins.run(
            s.id, s.title, s.developer, s.list_type, s.capsule, s.hero, s.released, s.price,
            s.review_summary, s.review_tone, s.review_count, JSON.stringify(s.tags), s.ccu, s.owners_est, s.revenue_est,
            '[]', JSON.stringify(s.ranks), JSON.stringify(s.screenshots), s.description
          );
        }
        apps += r.items.length;
      }
      const ok = !errors.length;
      return {
        report: results.map(r => ({ source: r.source.label, count: r.items.length, error: r.error })),
        result: { day, countries: ['us'], lists: ok ? 4 : 0, charts: ok ? 2 : 0, apps, errors },
        count: apps,
        errors: errors.length,
      };
    },
  },

  metricsOf(g) {
    const rank = g.ranks?.[0]?.rank;
    return [
      { game_id: g.id, metric: 'ccu', value: g.ccu, kind: 'exact' },
      { game_id: g.id, metric: 'owners_est', value: g.owners_est, kind: 'estimate' },
      { game_id: g.id, metric: 'revenue_est', value: g.revenue_est, kind: 'estimate' },
      { game_id: g.id, metric: 'review_count', value: g.review_count, kind: 'exact' },
      { game_id: g.id, metric: 'price', value: g.price, kind: 'exact' },
      ...(rank != null ? [{ game_id: g.id, metric: 'rank', value: rank, kind: 'rank' }] : []),
    ];
  },

  routes: [
    { method: 'GET', path: /^\/api\/steam$/, handler: ctx => ctx.json(listSteam(ctx.searchParams)) },
    {
      method: 'GET', path: /^\/api\/steam\/([^/]+)$/, handler: async ctx => {
        const g = await getSteamGame(decodeURIComponent(ctx.match[1]));
        return g ? ctx.json(g) : ctx.json({ error: 'Không tìm thấy game Steam' }, 404);
      },
    },
  ],

  listItems() {
    return db.prepare('SELECT * FROM steam_games').all().map(r => {
      const tags = parseJson(r.tags_json, []);
      const ranks = parseJson(r.ranks_json, []);
      return listItem({
        store: 'steam',
        id: r.id,
        href: `#steam=${encodeURIComponent(r.id)}`,
        title: r.title,
        developer: r.developer || 'Steam',
        icon: r.capsule || r.hero || '',
        genre: tags.slice(0, 2).join(' · ') || 'Steam',
        tags,
        countries: [...new Set(ranks.map(rk => (rk.country ?? '').toLowerCase()).filter(Boolean))],
        released: r.released || null,
        installs: r.owners_est || null,
        downloads_lifetime: r.owners_est || null,
        revenue_lifetime: r.revenue_est || null,
        reviews: r.review_count || null,
        price: r.price ?? 0,
      });
    });
  },

  counts: () => ({ steam: db.prepare('SELECT COUNT(*) AS n FROM steam_games').get().n }),

  // runRealSync --clear-mock: drop the seeded demo rows (mock screenshots) so only real Steam data remains.
  clearMock() {
    db.exec("DELETE FROM steam_games WHERE capsule LIKE '/media/shot/%'");
  },

  linkMobile({ matchTitle }) {
    const upd = db.prepare('UPDATE steam_games SET mobiles_json = ? WHERE id = ?');
    for (const g of db.prepare('SELECT id, title FROM steam_games').all()) {
      const matched = matchTitle(g.title).map(a => ({ store: a.store, id: a.id, title: a.title }));
      if (matched.length) upd.run(JSON.stringify(matched.slice(0, 2)), g.id);
    }
  },
};

export default steam;
