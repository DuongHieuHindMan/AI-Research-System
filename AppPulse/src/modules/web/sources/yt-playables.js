// YouTube Playables from game-analytics.ru/yt-playables: plays ("Запуски"), plays gained in 30 days, publish date; 25 games per
// page, sorted by plays, pages up to APPPULSE_WEB_YT_MAX_PAGES (default 30 = 750 games, ~5 min at the site's Crawl-delay of 10 s;
// the site has ~146 pages). robots.txt group `*` has no Disallow (see game-analytics.js). Plays are rounded by the site -> 'estimate'.
import { knob, row } from '../util.js';
import { readList } from './game-analytics.js';

export const toRows = parsed => parsed.map(g => row('yt-playables', {
  id: `yt:${g.url.split('/').pop()}`, title: g.title, developer: g.developer, genre: 'YouTube Playables', platform: 'YouTube Playables',
  thumbnail: g.icon, play_url: g.play || g.url, store_url: g.url, released: g.published, rank: g.rank, ranked: true,
  tags: ['YouTube Playables'], screenshots: g.icon ? [g.icon] : [],
  stats: { ...(g.plays != null && { plays: [g.plays, 'estimate'] }), ...(g.gain != null && { plays_30d: [g.gain, 'estimate'] }) },
}));

export default {
  id: 'yt-playables',
  label: 'YouTube Playables',
  short: 'YouTube Playables',
  order: 110,
  timeoutMs: 20 * 60e3, // waits behind the game-analytics requests (shared 10 s delay)
  fetch: async () => toRows(await readList('yt-playables', knob('YT_MAX_PAGES', 30))),
};
