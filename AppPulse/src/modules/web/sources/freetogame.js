// FreeToGame public API: every browser game (72 in 2026-12). The API docs allow free use with a link back; robots.txt
// disallows /api/* for crawlers, so this is one request per sync, no crawling.
import { getJson, row, toIsoDay } from '../util.js';

export function parse(arr) {
  if (!Array.isArray(arr)) throw new Error('FreeToGame: danh sách không phải mảng (cấu trúc đổi?)');
  return arr.map((g, idx) => row('freetogame', {
    id: `ftg:${g.id}`,
    title: String(g.title || '').trim(),
    developer: String(g.developer || g.publisher || 'Unknown').trim(),
    genre: String(g.genre || 'Browser').trim(),
    platform: String(g.platform || 'Web Browser').trim(),
    thumbnail: g.thumbnail || '',
    play_url: g.game_url || g.freetogame_profile_url || '',
    store_url: g.freetogame_profile_url || g.game_url || '',
    released: toIsoDay(g.release_date),
    rank: idx + 1,
    tags: [g.genre, 'Free-to-Play', g.publisher].filter(Boolean).slice(0, 4),
    screenshots: g.thumbnail ? [g.thumbnail] : [],
    description: String(g.short_description || '').trim(),
  })).filter(x => x.title);
}

export default {
  id: 'freetogame',
  label: 'FreeToGame Browser',
  order: 20,
  fetch: async () => parse(await getJson('https://www.freetogame.com/api/games?platform=browser&sort-by=popularity', 'FreeToGame')),
};
