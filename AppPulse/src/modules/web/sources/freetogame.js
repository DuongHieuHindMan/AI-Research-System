import { getJson, toIsoDay } from '../util.js';

export default {
  id: 'freetogame',
  label: 'FreeToGame Browser',
  order: 20,
  async fetch() {
    const arr = await getJson('https://www.freetogame.com/api/games?platform=browser&sort-by=popularity', 'FreeToGame');
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, 45).map((g, idx) => ({
      id: `ftg:${g.id}`,
      source: 'freetogame',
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
  },
};
