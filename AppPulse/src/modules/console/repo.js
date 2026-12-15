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

export function listConsoleGames(params) {
  const platform = params.get('platform') || '';
  const genre = params.get('genre') || '';
  const pricing = params.get('pricing') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'rank';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM console_games').all().map(r => ({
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

  const genres = [...new Set(all.map(g => g.genre).filter(Boolean))].sort();
  const counts = {
    ps: all.filter(g => g.platform === 'ps').length,
    xbox: all.filter(g => g.platform === 'xbox').length,
    nintendo: all.filter(g => g.platform === 'nintendo').length,
  };

  let rows = all;
  if (platform) rows = rows.filter(g => g.platform === platform);
  if (genre) rows = rows.filter(g => g.genre === genre);
  if (pricing === 'free') rows = rows.filter(g => (g.price ?? 0) === 0);
  else if (pricing === 'paid') rows = rows.filter(g => (g.price ?? 0) > 0);
  else if (pricing === 'discount') rows = rows.filter(g => (g.discount_pct ?? 0) > 0);
  if (q) {
    rows = rows.filter(g =>
      g.title.toLowerCase().includes(q)
      || g.publisher.toLowerCase().includes(q)
      || g.genre.toLowerCase().includes(q)
    );
  }

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    if (sort === 'price') return ((a.price ?? 0) - (b.price ?? 0)) * sign;
    if (sort === 'discount') return ((a.discount_pct ?? 0) - (b.discount_pct ?? 0)) * sign;
    if (sort === 'score') {
      if (a.score == null && b.score == null) return 0;
      if (a.score == null) return 1;
      if (b.score == null) return -1;
      return (a.score - b.score) * sign;
    }
    if (sort === 'released') {
      if (!a.released && !b.released) return 0;
      if (!a.released) return 1;
      if (!b.released) return -1;
      return a.released.localeCompare(b.released) * sign;
    }
    return ((a.rank ?? 999) - (b.rank ?? 999)) * sign || a.title.localeCompare(b.title);
  });

  return {
    total: rows.length,
    page,
    pageSize,
    genres,
    counts,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
  };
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
