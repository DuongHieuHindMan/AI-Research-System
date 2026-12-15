// Steam queries (moved from src/db.js listSteam + the /api/steam/:id handler in server.js).
import { db, parseJson } from '../../db.js';
import { fetchSteamDetail } from './util.js';

export function listSteam(params) {
  const list = params.get('list') || 'top';
  const tag = params.get('tag') || '';
  const tone = params.get('tone') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'revenue';
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM steam_games').all().map(r => ({
    id: r.id,
    title: r.title,
    developer: r.developer,
    list_type: r.list_type,
    capsule: r.capsule,
    hero: r.hero,
    released: r.released,
    price: r.price,
    review_summary: r.review_summary,
    review_tone: r.review_tone,
    review_count: r.review_count,
    tags: parseJson(r.tags_json, []),
    ccu: r.ccu,
    owners_est: r.owners_est,
    revenue_est: r.revenue_est,
    mobiles: parseJson(r.mobiles_json, []),
    ranks: parseJson(r.ranks_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description,
  }));

  const tags = [...new Set(all.flatMap(g => g.tags))].sort();
  let rows = all;
  if (list && list !== 'all' && list !== 'top') {
    if (list === 'indie') rows = rows.filter(g => g.list_type === 'indie' || g.tags.includes('Indie'));
    else if (list === 'trending') rows = rows.filter(g => g.list_type === 'trending' || g.ccu >= 15000);
    else rows = rows.filter(g => g.list_type === list);
  }
  if (tag) rows = rows.filter(g => g.tags.includes(tag));
  if (tone) rows = rows.filter(g => g.review_tone === tone);
  if (q) rows = rows.filter(g => g.title.toLowerCase().includes(q) || g.developer.toLowerCase().includes(q));

  const sign = dir === 'asc' ? 1 : -1;
  const val = g => (sort === 'released' ? (g.released || '') : sort === 'price' ? (g.price ?? 0) : sort === 'ccu' ? (g.ccu ?? 0) : sort === 'owners' ? (g.owners_est ?? 0) : (g.revenue_est ?? 0));
  rows.sort((a, b) => (val(a) < val(b) ? -sign : val(a) > val(b) ? sign : 0));

  return { total: rows.length, page, pageSize, tags, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
}

/** Detail; when the stored tags are empty, fetches them live once and stores them. null = not found. */
export async function getSteamGame(id) {
  const r = db.prepare('SELECT * FROM steam_games WHERE id = ?').get(id);
  if (!r) return null;
  let tags = parseJson(r.tags_json, []);
  if (!tags.length) {
    const live = await fetchSteamDetail(id).catch(() => null);
    if (live?.tags?.length) { tags = live.tags; db.prepare('UPDATE steam_games SET tags_json = ? WHERE id = ?').run(JSON.stringify(tags), id); }
  }
  return {
    id: r.id, title: r.title, developer: r.developer, capsule: r.capsule, hero: r.hero,
    released: r.released, price: r.price, review_summary: r.review_summary, review_tone: r.review_tone,
    review_count: r.review_count, tags, ccu: r.ccu, owners_est: r.owners_est,
    revenue_est: r.revenue_est, mobiles: parseJson(r.mobiles_json, []), ranks: parseJson(r.ranks_json, []),
    screenshots: parseJson(r.screenshots_json, []), description: r.description,
  };
}
