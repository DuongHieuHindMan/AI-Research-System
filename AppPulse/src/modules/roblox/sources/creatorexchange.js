// Creator Exchange: /api/v2/roblox/discover, the JSON its home tables load (robots.txt allows exactly this API path).
// Revenue, revenue per visit and minutes played are the site's estimates: Roblox publishes none of them. 2 requests per sync.
import { collector, getText } from '../lib.js';

const TABS = ['top_earning', 'most_playing']; // 48 games each (the API's maximum)

export function parse(body, tab) {
  const games = body?.games;
  if (!Array.isArray(games) || !games.length || games[0].universeId == null || !('revenue' in games[0])) throw new Error('Creator Exchange: API đổi cấu trúc (không thấy games[].universeId/revenue)');
  const c = collector();
  games.forEach((g, i) => {
    if (!g.universeId || !g.name) return;
    const id = String(g.universeId);
    c.item({
      id, title: g.name, genre: g.genre_l1, released: g.created?.slice(0, 10), icon: g.iconUrl,
      extra: { links: { creatorexchange: `https://creatorexchange.io/roblox-game/${id}` } },
    });
    if (tab === 'top_earning') c.add(id, 'rank_top_earning', i + 1, 'rank'); // "Roblox's Top Earning chart, in Roblox's order"
    c.add(id, 'revenue_day_robux', g.revenue, 'estimate');
    c.add(id, 'revenue_per_visit_robux', g.revenuePerVisit, 'estimate');
    c.add(id, 'minutes_30d', g.minutesPlayed30d, 'estimate');
    c.add(id, 'ccu', g.playing);
    c.add(id, 'visits', g.visits);
    c.add(id, 'favorites', g.favoritedCount);
    if (g.likeRatio != null) c.add(id, 'like_percent', Math.round(g.likeRatio * 10) / 10);
  });
  return c.done();
}

export default {
  id: 'creatorexchange', label: 'Creator Exchange', order: 70, timeoutMs: 60000,
  async fetch() {
    const out = { items: [], metrics: [] };
    for (const tab of TABS) {
      const part = parse(JSON.parse(await getText(`https://creatorexchange.io/api/v2/roblox/discover?tab=${tab}&limit=48&minCcu=50&withStats=true`)), tab);
      out.items.push(...part.items);
      out.metrics.push(...part.metrics);
    }
    return out;
  },
};