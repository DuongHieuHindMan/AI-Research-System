// CrazyGames: the __NEXT_DATA__ JSON of /new (70 games per page; the site answers 404 after page 10, so 700 of its 4,979 new games, 2026-12) carries plays, votes and
// likes per game; /hot (48 games) gives the site's popularity order. APPPULSE_WEB_CRAZYGAMES_MAX_PAGES caps the crawl.
// robots.txt disallows only /u/, /uid/, search and previews.
import { getText, knob, paged, row } from '../util.js';

const BASE = 'https://www.crazygames.com';

/** HTML of a listing page -> { items: raw games, total }; throws when the data block is gone. */
export function parsePage(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const games = m && JSON.parse(m[1])?.props?.pageProps?.games;
  if (!Array.isArray(games?.items)) throw new Error('CrazyGames: không đọc được __NEXT_DATA__ games (cấu trúc đổi?)');
  return { items: games.items, total: games.pagination?.total ?? games.total ?? null };
}

export function toRow(g, rank, ranked) {
  const votes = Number(g.totalVotes) || 0, likes = Number(g.totalLikes) || 0;
  const cover = g.cover ? `https://images.crazygames.com/${g.cover}?auto=format,compress&q=75&cs=strip&w=273&h=154` : '';
  const stats = {};
  if (g.totalPlays != null) stats.plays = [Number(g.totalPlays), 'exact'];
  if (g.totalVotes != null) stats.votes = [votes, 'exact'];
  if (g.totalLikes != null) stats.likes = [likes, 'exact'];
  if (votes > 0) stats.rating = [Math.round(likes / votes * 1000) / 10, 'exact'];
  return row('crazygames', {
    id: `cg:${g.id}`,
    title: String(g.name || '').trim(),
    genre: g.categoryName || 'HTML5',
    platform: `HTML5${g.mobileFriendly ? ' · Mobile Web' : ' · Browser'}`,
    thumbnail: cover,
    play_url: `${BASE}/game/${g.slug}`,
    store_url: `${BASE}/game/${g.slug}`,
    rank, ranked,
    tags: [g.releaseYear, g.isOriginal ? 'Original' : null, ...(g.gameThumbLabels ?? [])].filter(Boolean).map(String),
    screenshots: cover ? [cover] : [],
    stats,
  });
}

export default {
  id: 'crazygames',
  label: 'CrazyGames',
  order: 40,
  timeoutMs: 20 * 60e3,
  async fetch() {
    const hot = parsePage(await getText(`${BASE}/hot`)).items.map(g => String(g.id));
    const all = await paged(async n => parsePage(await getText(`${BASE}/new?page=${n}`)).items,
      { max: knob('CRAZYGAMES_MAX_PAGES'), concurrency: 2, delayMs: 500, budgetMs: 15 * 60e3, name: 'crazygames' });
    const seen = new Set();
    const games = all.filter(g => !seen.has(g.id) && seen.add(g.id));
    return games.map((g, i) => {
      const h = hot.indexOf(String(g.id));
      return toRow(g, h >= 0 ? h + 1 : hot.length + i + 1, h >= 0);
    }).filter(g => g.title);
  },
};
