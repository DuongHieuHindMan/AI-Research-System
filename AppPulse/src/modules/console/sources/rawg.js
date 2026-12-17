// RAWG (api.rawg.io, free key): release date, genre, developer and Metacritic score for reference games that still
// lack a release date. Runs only when RAWG_API_KEY is set in .env; without it the source returns nothing.
// Per sync at most MAX_GAMES games x 2 requests (search, then the game for its developers); the free plan allows 20,000 a month.
import { collector } from '../../../lib/collector.js';
import { getText, titleKey } from '../util.js';

const API = 'https://api.rawg.io/api/games';
const MAX_GAMES = 10;

/** Search answer -> the result whose name is this game (same title key), or undefined: a near match is not taken. */
export const pickResult = (search, id) => (search?.results ?? []).find(r => titleKey(r.name) === id);

/** A RAWG game (search result, optionally merged with its detail) -> { item, metrics } for the stored game `g`. */
export function parse(r, g) {
  const c = collector();
  c.item({ id: g.id, title: g.title, released: r.released, genre: r.genres?.[0]?.name, developer: r.developers?.[0]?.name, extra: { links: { rawg: `https://rawg.io/games/${r.slug}` } } });
  c.add(g.id, 'metacritic', r.metacritic, 'exact');
  return c.done();
}

export default {
  id: 'rawg', label: 'RAWG', order: 90, shared: true,
  async fetch({ db, platform }) {
    const key = process.env.RAWG_API_KEY?.trim();
    if (!key) return [];
    // Sources of one sync run side by side, so this sees the games saved by earlier syncs.
    // shortcut: a game RAWG does not know is asked about again (random pick spreads the budget), remember misses once that wastes requests.
    const todo = db.prepare('SELECT id, title FROM games WHERE platform = ? AND released IS NULL ORDER BY random() LIMIT ?').all(platform.id, MAX_GAMES);
    const out = { items: [], metrics: [] };
    for (const g of todo) {
      const hit = pickResult(JSON.parse(await getText(`${API}?key=${key}&search=${encodeURIComponent(g.title)}&search_precise=true&page_size=5`)), g.id);
      if (!hit) continue;
      const detail = JSON.parse(await getText(`${API}/${hit.id}?key=${key}`));
      const one = parse({ ...hit, ...detail }, g);
      out.items.push(...one.items);
      out.metrics.push(...one.metrics);
    }
    return out;
  },
};
