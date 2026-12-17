// Rotrends: the JSON endpoint its own /games table calls (api.rotrends.com; robots.txt allows "*"). Games by players now,
// with the site's average-session estimate. PAGES requests per sync, a short pause between them.
// Rotrends keys games by universe id, so every row is kept (the place-id sources resolve only a few new ids a sync).
import { collector, getText, sleep } from '../lib.js';

const FIELDS = 'game_name,place_id,icon_url,creator_name,primary_genre,created,playing,visits,favorited_count,like_ratio,up_votes,down_votes,est_avg_session_duration_naive';
const PAGES = 12; // 100 games each (the API's maximum), of ~383k: the top ~1,200 by players now (~700+ CCU at the last page)

export function parse(body) {
  const games = body?.data?.games;
  if (!Array.isArray(games) || !games.length || games[0].game_id == null || !('playing' in games[0])) throw new Error('Rotrends: API đổi cấu trúc (không thấy data.games[].game_id/playing)');
  const c = collector();
  for (const g of games) {
    if (!g.game_id || !g.game_name) continue;
    const id = String(g.game_id);
    c.item({
      id, title: g.game_name, developer: g.creator_name, genre: g.primary_genre, released: g.created?.slice(0, 10), icon: g.icon_url,
      url: g.place_id && `https://www.roblox.com/games/${g.place_id}`,
      extra: { links: { rotrends: `https://www.rotrends.com/game/${id}` } },
    });
    c.add(id, 'ccu', g.playing);
    c.add(id, 'visits', g.visits);
    c.add(id, 'favorites', g.favorited_count);
    c.add(id, 'likes', g.up_votes);
    c.add(id, 'dislikes', g.down_votes);
    if (g.like_ratio != null) c.add(id, 'like_percent', Math.round(g.like_ratio * 1000) / 10);
    if (g.est_avg_session_duration_naive != null) c.add(id, 'avg_session_min', Math.round(g.est_avg_session_duration_naive / 6) / 10, 'estimate');
  }
  return c.done();
}

export default {
  id: 'rotrends', label: 'Rotrends', order: 50, timeoutMs: 60000,
  async fetch() {
    const out = { items: [], metrics: [] };
    for (let page = 1; page <= PAGES; page++) {
      if (page > 1) await sleep(300);
      const part = parse(JSON.parse(await getText(`https://api.rotrends.com/explore/games/all?page=${page}&page_size=100&sort=-playing&fields=${FIELDS}`)));
      out.items.push(...part.items);
      out.metrics.push(...part.metrics);
    }
    return out;
  },
};