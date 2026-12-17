// Console queries (moved from src/db.js listConsoleGames + the /api/console/:platform/:id handler).
import { db, parseJson } from '../../db.js';
import { detailGeneric, latestMetrics, listGeneric } from '../../core/generic.js';
import { titleKey } from './util.js';

// Store platform of a console_games row -> sub-platform in the reference metric names (players_now_<sub>...).
const SUB = { ps: 'ps', xbox: 'xbox', nintendo: 'switch' };
// What the UI needs to name a metric and its source.
const naming = p => ({ labels: p.metricLabels ?? {}, sources: Object.fromEntries(p.sources.map(s => [s.id, s.label])) });

/** Reference games ranked by estimated players on one sub-platform; `store` = '<platform>:<id>' of the store listing with the same title key, if any. */
export function listPlayers(p, params) {
  const sub = Object.values(SUB).includes(params.get('sub')) ? params.get('sub') : 'ps';
  const out = listGeneric(p, new URLSearchParams({ sort: `players_now_${sub}`, dir: 'desc', has: '1', page_size: '50', page: params.get('page') ?? '1', q: params.get('q') ?? '' }));
  const store = new Map();
  for (const r of db.prepare('SELECT platform, id, title FROM console_games ORDER BY rank').all()) {
    const key = titleKey(r.title);
    if (SUB[r.platform] === sub && !store.has(key)) store.set(key, `${r.platform}:${r.id}`);
  }
  const counts = Object.fromEntries(Object.values(SUB).map(s => [s, 0]));
  for (const m of latestMetrics(p).values()) for (const s of Object.keys(counts)) if (m[`players_now_${s}_max`]) counts[s]++;
  return { ...out, sub, counts, ...naming(p), rows: out.rows.map(g => ({ ...g, store: store.get(g.id) ?? null })) };
}

/** { rows: { '<platform>:<id>': { id, lo, hi, source, day } } }: the player estimate of every store listing that has one. */
export function storeEstimates(p) {
  const metrics = latestMetrics(p), rows = {};
  for (const r of db.prepare('SELECT platform, id, title FROM console_games').all()) {
    const id = titleKey(r.title), m = metrics.get(id), base = `players_now_${SUB[r.platform]}`, hi = m?.[`${base}_max`];
    if (hi) rows[`${r.platform}:${r.id}`] = { id, lo: m[`${base}_min`]?.value ?? null, hi: hi.value, source: hi.source, day: hi.day };
  }
  return { ...naming(p), rows };
}

/** One reference game by ?id=<title key> or ?title=<any spelling>: every metric of every source (history) + links; { id: null } when unknown. */
export function refDetail(p, params) {
  const d = detailGeneric(p, params.get('id') || titleKey(params.get('title')));
  return { ...(d ?? { id: null, history: [] }), ...naming(p) };
}

const PAGE_SIZE = 50;
// Sort key -> SQL; NULLs (no score / release date) go last either way; ties fall back to rank, then title.
const SORT_SQL = { rank: 'rank', title: 'title COLLATE NOCASE', price: 'price', discount: 'discount_pct', score: 'score', released: 'released' };

/** One page of the store list, filtered and sorted in SQL (the table holds the whole store catalogs: ~30k rows). */
export function listConsoleGames(params) {
  const platform = params.get('platform') || '';
  const genre = params.get('genre') || '';
  const pricing = params.get('pricing') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = SORT_SQL[params.get('sort')] ? params.get('sort') : 'rank';
  const dir = params.get('dir') === 'desc' ? 'DESC' : 'ASC';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const where = [], args = [];
  if (platform) { where.push('platform = ?'); args.push(platform); }
  if (genre) { where.push("COALESCE(NULLIF(genre, ''), 'Game') = ?"); args.push(genre); }
  if (pricing === 'free') where.push('COALESCE(price, 0) = 0');
  else if (pricing === 'paid') where.push('price > 0');
  else if (pricing === 'discount') where.push('discount_pct > 0');
  if (q) {
    const like = `%${q.replace(/[!%_]/g, '!$&')}%`; // '!' escapes LIKE wildcards in the text
    where.push("(LOWER(title) LIKE ? ESCAPE '!' OR LOWER(COALESCE(publisher, '')) LIKE ? ESCAPE '!' OR LOWER(COALESCE(NULLIF(genre, ''), 'Game')) LIKE ? ESCAPE '!')");
    args.push(like, like, like);
  }
  const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const col = SORT_SQL[sort];
  const order = `${['rank', 'title'].includes(sort) ? '' : `${col} IS NULL, `}${col} ${dir}${sort === 'rank' ? ', title COLLATE NOCASE' : ', rank, title COLLATE NOCASE'}`;

  const total = db.prepare(`SELECT COUNT(*) AS n FROM console_games ${cond}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM console_games ${cond} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE).map(r => ({
    platform: r.platform,
    id: r.id,
    title: r.title,
    publisher: r.publisher || '',
    genre: r.genre || 'Game',
    sub_platforms: parseJson(r.sub_platforms_json, []),
    cover: r.cover || '',
    hero: r.hero || '',
    released: r.released,
    price: r.price ?? 0,
    base_price: r.base_price ?? 0,
    discount_pct: r.discount_pct ?? 0,
    currency: r.currency || 'USD',
    score: r.score,
    ratings: r.ratings,
    rank: r.rank ?? 999,
    chart: r.chart || '',
    store_url: r.store_url || '',
    tags: parseJson(r.tags_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description || '',
  }));
  const genres = db.prepare("SELECT DISTINCT COALESCE(NULLIF(genre, ''), 'Game') AS g FROM console_games ORDER BY g").all().map(r => r.g);
  const counts = { ps: 0, xbox: 0, nintendo: 0, ...Object.fromEntries(db.prepare('SELECT platform, COUNT(*) AS n FROM console_games GROUP BY platform').all().map(r => [r.platform, r.n])) };
  return { total, page, pageSize: PAGE_SIZE, genres, counts, rows };
}

export function getConsoleGame(platform, id) {
  const r = db.prepare('SELECT * FROM console_games WHERE platform = ? AND id = ?').get(platform, id);
  if (!r) return null;
  return {
    platform: r.platform, id: r.id, title: r.title, publisher: r.publisher, genre: r.genre,
    sub_platforms: parseJson(r.sub_platforms_json, []), cover: r.cover, hero: r.hero, released: r.released,
    price: r.price, base_price: r.base_price, discount_pct: r.discount_pct, currency: r.currency,
    score: r.score, ratings: r.ratings, rank: r.rank, chart: r.chart, store_url: r.store_url,
    tags: parseJson(r.tags_json, []), screenshots: parseJson(r.screenshots_json, []), description: r.description,
  };
}
