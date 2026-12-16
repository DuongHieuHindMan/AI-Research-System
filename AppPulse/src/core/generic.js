// Defaults for platforms that keep no table of their own: games go to `games`, numbers to `game_metrics`.
import { db, parseJson } from '../db.js';
import { listItem } from './list.js';

const nowIso = () => new Date().toISOString();

export function saveGeneric(results, { platform: p }) {
  const up = db.prepare(`
    INSERT INTO games (platform, id, source, title, developer, genre, released, url, icon, extra_json, first_seen, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (platform, id) DO UPDATE SET
      source = excluded.source,
      title = excluded.title,
      developer = COALESCE(excluded.developer, games.developer),
      genre = COALESCE(excluded.genre, games.genre),
      released = COALESCE(excluded.released, games.released),
      url = COALESCE(excluded.url, games.url),
      icon = COALESCE(excluded.icon, games.icon),
      extra_json = json_patch(games.extra_json, excluded.extra_json),
      updated_at = excluded.updated_at
  `);
  const ts = nowIso();
  let count = 0;
  for (const r of results) {
    if (r.error) continue;
    for (const g of r.items) {
      if (g?.id == null || !g.title) continue;
      up.run(p.id, String(g.id), r.source.id, g.title, g.developer ?? null, g.genre ?? null, g.released ?? null,
        g.url ?? null, g.icon ?? null, JSON.stringify(g.extra ?? {}), ts, ts);
      count++;
    }
  }
  return { count };
}

const KIND_ORDER = { exact: 0, rank: 1, estimate: 2, band: 3 };

// The value shown for every metric of a game when several sources report it: newest day, then kind
// (exact > rank > estimate > band), then the platform's optional `sourcePriority` list, then source id.
export function latestMetrics(p, ids = null) {
  const pri = s => { const i = (p.sourcePriority ?? []).indexOf(s); return i < 0 ? 1e9 : i; };
  // A platform with reference sources (`shared`, console) also stores per-listing metrics of its own store sources: 100k+ rows a day that
  // no list reads, so read only the reference sources there.
  const shared = (p.sources ?? []).filter(s => s.shared).map(s => s.id);
  const rows = db.prepare(`SELECT game_id, metric, value, kind, source, day FROM game_metrics WHERE platform = ?${shared.length ? ` AND source IN (${shared.map(() => '?').join(',')})` : ''}`).all(p.id, ...shared);
  rows.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)
    || (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9)
    || pri(a.source) - pri(b.source)
    || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  const by = new Map();
  for (const m of rows) {
    if (ids && !ids.has(m.game_id)) continue;
    const g = by.get(m.game_id) ?? {};
    if (!(m.metric in g)) g[m.metric] = { value: m.value, kind: m.kind, source: m.source, day: m.day };
    by.set(m.game_id, g);
  }
  return by;
}

// `updated` = the game's own last update (not the row's `updated_at`), kept in extra.updated by sources that know it; only present when known.
const toGame = (r, metrics) => {
  const extra = parseJson(r.extra_json, {});
  return {
    id: r.id, title: r.title, developer: r.developer, genre: r.genre, released: r.released, ...(extra.updated ? { updated: extra.updated } : {}),
    url: r.url, icon: r.icon, source: r.source, first_seen: r.first_seen, updated_at: r.updated_at,
    extra, metrics: metrics ?? {},
  };
};

export function listGeneric(p, params) {
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') ?? p.columns?.[0]?.metric ?? 'title';
  const dir = params.get('dir') === 'asc' ? 1 : -1;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get('page_size')) || 100));
  const metrics = latestMetrics(p);
  let rows = db.prepare('SELECT * FROM games WHERE platform = ?').all(p.id).map(r => toGame(r, metrics.get(r.id)));
  if (q) rows = rows.filter(g => `${g.title} ${g.developer ?? ''}`.toLowerCase().includes(q));
  // A band has no single value: a column naming its base (<metric>_min / <metric>_max) sorts by the upper end.
  const key = g => (g.metrics[sort] ?? g.metrics[`${sort}_max`])?.value ?? g[sort] ?? null;
  if (params.get('has')) rows = rows.filter(g => key(g) != null);   // has=1: only games that report the sorted metric
  rows.sort((a, b) => {
    const va = key(a), vb = key(b);
    if (va == null) return vb == null ? 0 : 1;   // missing values always last
    if (vb == null) return -1;
    return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
  });
  return { platform: p.id, total: rows.length, page, pageSize, columns: p.columns ?? [], rows: rows.slice((page - 1) * pageSize, page * pageSize) };
}

export function detailGeneric(p, id) {
  const r = db.prepare('SELECT * FROM games WHERE platform = ? AND id = ?').get(p.id, id);
  if (!r) return null;
  const history = db.prepare(`
    SELECT day, metric, value, kind, source FROM game_metrics
    WHERE platform = ? AND game_id = ? ORDER BY day ASC, metric ASC
  `).all(p.id, id);
  return { ...toGame(r, latestMetrics(p, new Set([id])).get(id)), history };
}

export function genericRoutes(p) {
  const base = p.api.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [
    { method: 'GET', path: new RegExp(`^/api/${base}$`), handler: ctx => ctx.json(listGeneric(p, ctx.searchParams)) },
    {
      method: 'GET', path: new RegExp(`^/api/${base}/([^/]+)$`), handler: ctx => {
        const d = detailGeneric(p, decodeURIComponent(ctx.match[1]));
        return d ? ctx.json(d) : ctx.json({ error: `Không tìm thấy game ${p.label}` }, 404);
      },
    },
  ];
}

export function genericCounts(p) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM games WHERE platform = ?').get(p.id).n;
  return n ? { [p.id]: n } : {};
}

export function genericListItems(p) {
  const metrics = latestMetrics(p);
  return db.prepare('SELECT * FROM games WHERE platform = ?').all(p.id).map(r => {
    const m = metrics.get(r.id) ?? {};
    const v = k => m[k]?.value ?? null;
    return listItem({
      store: p.id, id: r.id, href: `#${p.id}=${encodeURIComponent(r.id)}`, title: r.title,
      developer: r.developer || p.label, icon: r.icon || '', genre: r.genre || p.label, released: r.released,
      downloads_lifetime: v('downloads_total') ?? v('visits'), downloads_month: v('downloads_month'),
      revenue_month: v('revenue_month'), revenue_lifetime: v('revenue_total'), score: v('rating'), ratings: v('ratings'),
    });
  });
}
