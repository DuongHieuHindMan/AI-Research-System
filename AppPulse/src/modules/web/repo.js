// Web Game queries (moved from src/db.js listWebGames + the /api/webgames/:id handler).
import { db, parseJson, withAppFigures } from '../../db.js';
import { detailGeneric, listGeneric } from '../../core/generic.js';

const toGame = r => ({
  id: r.id,
  source: r.source,
  title: r.title,
  developer: r.developer || '',
  genre: r.genre || 'Casual',
  platform: r.platform || 'HTML5',
  thumbnail: r.thumbnail || '',
  play_url: r.play_url || '',
  store_url: r.store_url || '',
  released: r.released,
  ...(r.updated ? { updated: r.updated } : {}), // only when known: the snapshot of the unfilled fixture stays as it was
  rank: r.rank ?? 999,
  tags: parseJson(r.tags_json, []),
  screenshots: parseJson(r.screenshots_json, []),
  description: r.description || '',
  mobiles: parseJson(r.mobiles_json, []),
});

// Original unpaged-in-SQL listing: kept as it was, the snapshot test pins its output. The UI uses listWebSite.
export function listWebGames(params, sourceIds) {
  const source = params.get('source') || '';
  const genre = params.get('genre') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'rank';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM web_games').all().map(toGame);
  const genres = [...new Set(all.map(g => g.genre).filter(Boolean))].sort();
  const sources = Object.fromEntries(sourceIds.map(id => [id, all.filter(g => g.source === id).length]));

  let rows = all;
  if (source) rows = rows.filter(g => g.source === source);
  if (genre) rows = rows.filter(g => g.genre === genre);
  if (q) {
    rows = rows.filter(g =>
      g.title.toLowerCase().includes(q)
      || g.developer.toLowerCase().includes(q)
      || g.genre.toLowerCase().includes(q)
      || g.tags.some(t => t.toLowerCase().includes(q))
    );
  }

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    if (sort === 'released') {
      if (!a.released && !b.released) return 0;
      if (!a.released) return 1;
      if (!b.released) return -1;
      return a.released.localeCompare(b.released) * sign;
    }
    return ((a.rank ?? 999) - (b.rank ?? 999)) * sign || a.title.localeCompare(b.title);
  });

  return { total: rows.length, page, pageSize, genres, sources, rows: rows.slice((page - 1) * pageSize, page * pageSize).map(g => ({ ...g, mobiles: withAppFigures(g.mobiles) })) };
}

const SORT = { rank: 'rank', title: 'title COLLATE NOCASE', released: 'released', updated: 'updated', plays: 'plays', votes: 'votes', rating: 'rating', gain_30d: 'gain_30d' };

/**
 * GET /api/webgames?site=<id|''>&q=&genre=&sort=&dir=&page=&page_size= : one site's listings (or all sites), paged in SQL.
 * `sites` carries every source with its row count, for the tabs.
 */
export function listWebSite(params, sources) {
  const site = params.get('site') || '';
  const genre = params.get('genre') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = SORT[params.get('sort')] ? params.get('sort') : 'rank';
  const dir = (params.get('dir') ?? (sort === 'rank' || sort === 'title' ? 'asc' : 'desc')) === 'desc' ? 'DESC' : 'ASC';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get('page_size')) || 50));

  const where = [], args = [];
  if (site) { where.push('source = ?'); args.push(site); }
  const scope = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const genres = db.prepare(`SELECT genre FROM web_games ${scope} GROUP BY genre ORDER BY COUNT(*) DESC, genre LIMIT 80`).all().map(r => r.genre).filter(Boolean).sort();
  if (genre) { where.push('genre = ?'); args.push(genre); }
  if (q) { where.push("instr(lower(title || ' ' || ifnull(developer, '') || ' ' || ifnull(genre, '') || ' ' || tags_json), ?) > 0"); args.push(q); }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM web_games ${filter}`).get(...args).n;
  // missing values last whatever the direction
  const order = sort === 'rank' ? `rank ${dir}, title COLLATE NOCASE` : `(${SORT[sort].split(' ')[0]} IS NULL), ${SORT[sort]} ${dir}, rank, title COLLATE NOCASE`;
  const rows = db.prepare(`SELECT * FROM web_games ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, pageSize, (page - 1) * pageSize)
    .map(r => ({ ...toGame(r), mobiles: withAppFigures(parseJson(r.mobiles_json, [])), plays: r.plays, votes: r.votes, rating: r.rating, gain_30d: r.gain_30d }));
  const counts = Object.fromEntries(db.prepare('SELECT source, COUNT(*) AS n FROM web_games GROUP BY source').all().map(r => [r.source, r.n]));
  const sites = sources.map(s => ({ id: s.id, label: s.short ?? s.label, name: s.label, count: counts[s.id] ?? 0 }));
  return { site, total, page, pageSize, genres, sites, all: Object.values(counts).reduce((a, b) => a + b, 0), rows };
}

export function getWebGame(id) {
  const r = db.prepare('SELECT * FROM web_games WHERE id = ?').get(id);
  if (!r) return null;
  // Detail returns raw columns (no list defaults), as the old /api/webgames/:id did.
  return {
    id: r.id, source: r.source, title: r.title, developer: r.developer, genre: r.genre, platform: r.platform,
    thumbnail: r.thumbnail, play_url: r.play_url, store_url: r.store_url, released: r.released, ...(r.updated ? { updated: r.updated } : {}), rank: r.rank,
    tags: parseJson(r.tags_json, []), screenshots: parseJson(r.screenshots_json, []),
    description: r.description, mobiles: parseJson(r.mobiles_json, []),
  };
}

/** The shared view of one listing's game: every site that lists it + all metrics by source ({ id: null } if none). */
export function webRef(p, id) {
  const key = db.prepare('SELECT title_key FROM web_games WHERE id = ?').get(id)?.title_key;
  const d = key ? detailGeneric(p, key) : null;
  if (!d) return { id: null };
  const sites = db.prepare('SELECT id, source, rank, plays, votes, rating, play_url, store_url FROM web_games WHERE title_key = ? ORDER BY source').all(key);
  return { id: key, extra: d.extra, history: d.history, sites };
}

/**
 * GET /api/webgames/top?metric=plays|votes&q=&page= : games ranked by one shared metric (the newest, most exact source per
 * game, from game_metrics), each with the sites that list it and the listing to open.
 */
export function listTop(p, params) {
  const metric = params.get('metric') === 'votes' ? 'votes' : 'plays';
  const out = listGeneric(p, new URLSearchParams({ sort: metric, dir: 'desc', has: '1', page_size: '50', page: params.get('page') ?? '1', q: params.get('q') ?? '' }));
  const find = db.prepare('SELECT id, source FROM web_games WHERE title_key = ? ORDER BY rank');
  return {
    ...out, metric,
    rows: out.rows.map(g => {
      const l = find.all(g.id);
      return { id: g.id, title: g.title, developer: g.developer, genre: g.genre, icon: g.icon, metrics: g.metrics, sites: l.map(x => x.source), web_id: l[0]?.id ?? null };
    }),
  };
}
