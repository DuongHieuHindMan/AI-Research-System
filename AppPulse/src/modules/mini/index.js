// WeChat + Douyin Mini-game platform: Gravity Engine + MomoRank charts (see ./sources), enriched in save().
// Owns the minigames and minigame_unmatches tables.
import { db, parseJson } from '../../db.js';
import { listItem } from '../../core/list.js';
import { cleanTitle, enrichMinigames } from './enrich.js';
import { getMinigameRow, listMinigames, unmatchMinigame } from './repo.js';
import { EXPECTED_LISTS, GRAVITY_PAGES, today } from './util.js';

const newGame = (row, fresh) => ({
  platform: row.platform, id: row.id, name: row.name, name_en: null, publisher: row.publisher, genre: null,
  description: row.description, icon: row.icon, first_seen: row.day, fresh, rising: false,
  ranks: [], apk: null, listings: [], lists: {}, ios_detail: null,
});

const listEntry = (row, day) => ({
  rank: row.rank, change: row.change, fresh: row.fresh, streak: 1, best: row.rank, points: [{ day, rank: row.rank }],
});

// Gravity rows create the games; fields missing on the first row are filled by later ones.
function mergeGravity(row, byKey, keyByName, day) {
  const key = `${row.platform}:${row.id}`;
  const g = byKey.get(key) ?? newGame({ ...row, day }, false);
  g.genre ||= row.genre;
  g.publisher ||= row.publisher;
  g.description ||= row.description;
  g.icon ||= row.icon;
  if (row.fresh) g.fresh = true;
  if (row.change != null && row.change >= 5) g.rising = true;
  if (!g.ranks.some(rk => rk.list === row.list)) g.ranks.push({ list: row.list, rank: row.rank });
  g.lists[row.list] = listEntry(row, day);
  byKey.set(key, g);
  keyByName.set(`${row.platform}:${cleanTitle(row.name)}`, key);
}

// MomoRank rows attach to a Gravity game with the same cleaned name, and only supply lists Gravity lacks.
function mergeMomo(row, byKey, keyByName, day) {
  const nameKey = `${row.platform}:${cleanTitle(row.name)}`;
  const key = keyByName.get(nameKey) || `${row.platform}:${row.id}`;
  const g = byKey.get(key) ?? newGame({ ...row, day }, row.fresh);
  if (!g.genre && row.category && row.category.length <= 16) g.genre = row.category;
  if (!g.description && row.category && row.category.length > 16) g.description = row.category;
  if (!g.icon && row.icon) g.icon = row.icon;
  if (row.fresh) g.fresh = true;
  if (!g.lists[row.list]) {
    if (row.change != null && row.change >= 5) g.rising = true;
    if (!g.ranks.some(rk => rk.list === row.list)) g.ranks.push({ list: row.list, rank: row.rank });
    g.lists[row.list] = listEntry(row, day);
  }
  byKey.set(key, g);
  keyByName.set(nameKey, key);
}

// Per-list summary rendered by public/sync-ui.js: {platform, list, source, day, rows, error}.
function buildReport(gravity, momo, day) {
  const report = [];
  if (gravity?.error) {
    for (const p of GRAVITY_PAGES) {
      for (const list of Object.values(p.listMap)) report.push({ platform: p.platform, list, source: 'gravity', day, rows: 0, error: gravity.error });
    }
  } else if (gravity) {
    report.push(...gravity.raw.report.map(r => ({ ...r, source: 'gravity', day })));
  }
  for (const r of momo?.raw?.report ?? []) {
    if (!report.some(x => x.platform === r.platform && x.list === r.list && x.rows > 0)) {
      report.push({ platform: r.platform, list: r.list, source: 'momorank', day, rows: r.rows, error: null });
    }
  }
  return report;
}

function collectGames(results, day) {
  const byKey = new Map();
  const keyByName = new Map();
  const by = id => results.find(r => r.source.id === id);
  for (const row of by('gravity')?.items ?? []) mergeGravity(row, byKey, keyByName, day);
  for (const row of by('momorank')?.items ?? []) mergeMomo(row, byKey, keyByName, day);
  return [...byKey.values()].map(g => {
    for (const l of EXPECTED_LISTS[g.platform]) {
      if (!g.lists[l]) g.lists[l] = { rank: null, change: null, fresh: false, streak: 0, best: null, points: [] };
    }
    g.ranks.sort((a, b) => a.rank - b.rank);
    return g;
  });
}

const mini = {
  id: 'mini',
  label: 'WeChat · Douyin Mini-game',
  order: 10,
  api: 'minigames',
  ui: { script: './minigame-ui.js', init: 'initMinigames' },

  migrate(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS minigames (
        platform TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_en TEXT,
        publisher TEXT,
        genre TEXT,
        description TEXT,
        icon TEXT,
        first_seen TEXT,
        fresh INTEGER DEFAULT 0,
        rising INTEGER DEFAULT 0,
        ranks_json TEXT DEFAULT '[]',
        apk_json TEXT,
        listings_json TEXT DEFAULT '[]',
        lists_json TEXT DEFAULT '{}',
        ios_detail_json TEXT,
        PRIMARY KEY (platform, id)
      );

      CREATE TABLE IF NOT EXISTS minigame_unmatches (
        platform TEXT NOT NULL,
        mini_id TEXT NOT NULL,
        store TEXT NOT NULL,
        app_id TEXT NOT NULL,
        PRIMARY KEY (platform, mini_id, store, app_id)
      );
    `);
  },

  sync: {
    label: 'Đồng bộ WeChat · Douyin Mini-games',
    // Rows are only upserted (never bulk-deleted), so a source that failed leaves its games and rank history untouched.
    async save(results) {
      const day = today();
      const games = collectGames(results, day);
      const report = buildReport(results.find(r => r.source.id === 'gravity'), results.find(r => r.source.id === 'momorank'), day);
      const errors = report.filter(x => x.error).length;
      if (!games.length) return { report, result: report, count: 0, errors };

      // Clear old mock seeded entries (whose IDs start with wx_ or dy_ and use /icon/local/)
      db.exec("DELETE FROM minigames WHERE icon LIKE '/icon/local/%';");

      const existingByKey = new Map();
      const existingByName = new Map();
      for (const r of db.prepare('SELECT * FROM minigames').all()) {
        const parsed = {
          platform: r.platform, id: r.id, name: r.name, name_en: r.name_en, first_seen: r.first_seen,
          lists: parseJson(r.lists_json, {}), apk: parseJson(r.apk_json, null),
          listings: parseJson(r.listings_json, []), ios_detail: parseJson(r.ios_detail_json, null),
        };
        existingByKey.set(`${r.platform}:${r.id}`, parsed);
        existingByName.set(`${r.platform}:${r.name}`, parsed);
      }

      // reads mobile tables (apps, pairs) read-only
      const trackedApps = db.prepare('SELECT store, id, title, developer, icon, url, released, revenue_month, downloads_month, sensortower_json FROM apps').all().map(r => ({
        ...r,
        sensortower: parseJson(r.sensortower_json, null),
      }));
      // reads mobile tables (apps, pairs) read-only
      const pairedIosByGp = new Map(db.prepare("SELECT gp_id, ios_id FROM pairs WHERE status = 'paired'").all().map(p => [p.gp_id, p.ios_id]));
      const unmatchedSet = new Set(
        db.prepare('SELECT platform, mini_id, store, app_id FROM minigame_unmatches').all()
          .map(r => `${r.platform}:${r.mini_id}:${r.store}:${r.app_id}`)
      );

      await enrichMinigames(games, { trackedApps, pairedIosByGp, existingByKey, unmatchedSet });

      const delObs = db.prepare('DELETE FROM minigames WHERE platform = ? AND id = ?');
      const upsert = db.prepare(`
        INSERT OR REPLACE INTO minigames (
          platform, id, name, name_en, publisher, genre, description, icon, first_seen, fresh, rising,
          ranks_json, apk_json, listings_json, lists_json, ios_detail_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const g of games) {
        let prev = existingByKey.get(`${g.platform}:${g.id}`);
        // Migrate old MomoRank-generated ID for the same game name (e.g. Douyin numeric ID -> Gravity tt... ID)
        if (!prev) {
          const sameName = existingByName.get(`${g.platform}:${g.name}`);
          if (sameName && sameName.id !== g.id) {
            prev = sameName;
            delObs.run(sameName.platform, sameName.id);
          }
        }
        const prevLists = prev?.lists ?? {};
        // Merge historical rank points if this mini-game was seen previously
        for (const [listKey, info] of Object.entries(g.lists)) {
          const oldPoints = prevLists?.[listKey]?.points ?? [];
          if (info.rank != null) {
            const merged = [...oldPoints.filter(p => p.day !== day), { day, rank: info.rank }].slice(-30);
            info.points = merged;
            info.streak = merged.length;
            info.best = Math.min(...merged.map(p => p.rank));
          } else if (oldPoints.length) {
            info.points = oldPoints.slice(-30);
          }
        }
        const finalListings = g.listings?.length ? g.listings : (prev?.listings ?? []);
        const finalIosDetail = g.ios_detail ?? prev?.ios_detail ?? null;
        upsert.run(
          g.platform, g.id, g.name, g.name_en || prev?.name_en || null, g.publisher, g.genre, g.description, g.icon,
          prev?.first_seen || g.first_seen, g.fresh ? 1 : 0, g.rising ? 1 : 0,
          JSON.stringify(g.ranks), g.apk ? JSON.stringify(g.apk) : null,
          JSON.stringify(finalListings),
          JSON.stringify(g.lists), finalIosDetail ? JSON.stringify(finalIosDetail) : null
        );
      }
      return { report, result: report, count: games.length, errors };
    },
  },

  // Chart rows carry only ranks; revenue/download estimates are found later in save() and live in minigames.listings_json.
  metricsOf: row => [{ game_id: `${row.platform}:${row.id}`, metric: `rank_${row.list}`, value: row.rank, kind: 'rank' }],

  routes: [
    { method: 'GET', path: /^\/api\/minigames$/, handler: ctx => ctx.json(listMinigames(ctx.searchParams, ctx.userEmail)) },
    {
      // No method filter: like the old handler, any method other than POST /unmatch gets the detail/ios answer.
      path: /^\/api\/minigames\/(wx|dy)\/([^/]+)(?:\/(ios|unmatch))?$/,
      handler: async ctx => {
        const [, platform, rawId, sub] = ctx.match;
        const row = getMinigameRow(platform, decodeURIComponent(rawId));
        if (!row) return ctx.json({ error: 'Không tìm thấy mini-game' }, 404);
        if (sub === 'ios') return ctx.json({ ios: parseJson(row.ios_detail_json, null) });
        if (sub === 'unmatch' && ctx.method === 'POST') {
          if (!ctx.isOwner) return ctx.json({ error: 'Chỉ Owner được phép sửa ghép cặp' }, 403);
          const { store, id: appId } = await ctx.readBody();
          unmatchMinigame(row, store, appId);
          return ctx.json({ ok: true });
        }
        return ctx.json({
          app: { platform: row.platform, id: row.id, name: row.name, nameEn: row.name_en, publisher: row.publisher, genre: row.genre, desc: row.description, icon: row.icon, first_seen: row.first_seen },
          lists: parseJson(row.lists_json, {}),
        });
      },
    },
  ],

  listItems() {
    return db.prepare('SELECT * FROM minigames').all().map(r => {
      const listings = parseJson(r.listings_json, []);
      const store = r.platform === 'dy' ? 'dy' : 'wx';
      const bestRev = listings.reduce((s, l) => s + (l.revenue_month ?? 0), 0) || null;
      const bestDl = listings.reduce((s, l) => s + (l.downloads_month ?? 0), 0) || null;
      const bestRel = listings.map(l => l.released).filter(Boolean).sort().pop() ?? r.first_seen ?? null;
      return listItem({
        store,
        id: r.id,
        href: `#mini=${r.platform}:${encodeURIComponent(r.id)}`,
        title: r.name,
        developer: r.name_en || r.publisher || (store === 'dy' ? 'Douyin Mini-game' : 'WeChat Mini-game'),
        icon: r.icon || '',
        genre: r.genre || 'Mini-game',
        countries: ['cn'],
        released: bestRel,
        downloads_month: bestDl,
        revenue_month: bestRev,
        fresh: Boolean(r.fresh),
        hasThisMonth: bestRev != null || bestDl != null,
      });
    });
  },

  counts: () => ({ mini: db.prepare('SELECT COUNT(*) AS n FROM minigames').get().n }),

  linkMobile({ matchTitle, normalizeTitle, appByStoreId }) {
    const upd = db.prepare('UPDATE minigames SET listings_json = ? WHERE platform = ? AND id = ?');
    for (const mg of db.prepare('SELECT platform, id, name, name_en, listings_json FROM minigames').all()) {
      const existing = parseJson(mg.listings_json, []);
      if (existing.length) {
        let changed = false;
        const refreshed = existing.map(l => {
          const tracked = appByStoreId.get(`${l.store}:${l.id}`);
          if (!tracked) return l;
          const nextRev = Math.max(l.revenue_month ?? 0, tracked.revenue_month ?? 0);
          const nextDl = Math.max(l.downloads_month ?? 0, tracked.downloads_month ?? 0);
          if (!l.tracked || nextRev !== l.revenue_month || nextDl !== l.downloads_month) changed = true;
          return { ...l, tracked: true, released: tracked.released || l.released, revenue_month: nextRev, downloads_month: nextDl };
        });
        if (changed) upd.run(JSON.stringify(refreshed), mg.platform, mg.id);
        continue;
      }
      const hits = [];
      for (const t of [mg.name, mg.name_en].filter(t => (normalizeTitle(t) ?? '').length >= 2)) {
        for (const a of matchTitle(t)) {
          if (!hits.some(h => h.store === a.store && h.id === a.id)) {
            hits.push({
              store: a.store, id: a.id, title: a.title, developer: a.developer, icon: a.icon,
              released: a.released, revenue_month: a.revenue_month ?? 0, downloads_month: a.downloads_month ?? 0, tracked: true,
            });
          }
        }
      }
      if (hits.length) upd.run(JSON.stringify(hits.slice(0, 2)), mg.platform, mg.id);
    }
  },
};

export default mini;
