// Web Game queries (moved from src/db.js listWebGames + the /api/webgames/:id handler).
import { db, parseJson } from '../../db.js';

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
  rank: r.rank ?? 999,
  tags: parseJson(r.tags_json, []),
  screenshots: parseJson(r.screenshots_json, []),
  description: r.description || '',
  mobiles: parseJson(r.mobiles_json, []),
});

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

  return { total: rows.length, page, pageSize, genres, sources, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
}

export function getWebGame(id) {
  const r = db.prepare('SELECT * FROM web_games WHERE id = ?').get(id);
  if (!r) return null;
  // Detail returns raw columns (no list defaults), as the old /api/webgames/:id did.
  return {
    id: r.id, source: r.source, title: r.title, developer: r.developer, genre: r.genre, platform: r.platform,
    thumbnail: r.thumbnail, play_url: r.play_url, store_url: r.store_url, released: r.released, rank: r.rank,
    tags: parseJson(r.tags_json, []), screenshots: parseJson(r.screenshots_json, []),
    description: r.description, mobiles: parseJson(r.mobiles_json, []),
  };
}
