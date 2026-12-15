// GameDistribution catalog JSON (the feed its own site loads). Max 100 per page; measured 220 pages = 21.9k games (2026-12).
// APPPULSE_WEB_GD_MAX_PAGES caps the crawl (default: until the catalog ends). robots.txt: no disallow.
import { getJson, knob, paged, row } from '../util.js';

const PAGE = 100;
const URL_ = 'https://catalog.api.gamedistribution.com/api/v2.0/rss/All/?collection=All&categories=All&tags=All&subType=all&type=all&mobile=all&rewarded=all&format=json';

export function parse(arr, offset = 0) {
  if (!Array.isArray(arr)) throw new Error('GameDistribution: danh mục không phải mảng (cấu trúc đổi?)');
  return arr.map((g, idx) => {
    const assets = Array.isArray(g.Asset) ? g.Asset : [];
    const genres = Array.isArray(g.Category) ? g.Category : g.Category ? [g.Category] : [];
    return row('gamedistribution', {
      id: `gd:${g.Md5 || offset + idx}`,
      title: String(g.Title || '').trim(),
      developer: g.Company || 'GameDistribution Studio',
      genre: genres[0] || 'Casual',
      platform: String(g.Mobile) === 'true' ? 'HTML5 · Mobile Web' : 'HTML5 · Browser',
      thumbnail: assets.find(a => a.includes('512x384')) || assets[0] || '',
      play_url: g.Url || '',
      store_url: g.Url || '',
      rank: offset + idx + 1,
      ranked: false, // catalog order, not a popularity chart
      tags: Array.isArray(g.Tag) ? g.Tag.slice(0, 6) : [],
      screenshots: assets.slice(0, 4),
      description: String(g.Description || g.Instructions || '').trim(),
    });
  }).filter(x => x.title);
}

export default {
  id: 'gamedistribution',
  label: 'GameDistribution',
  order: 10,
  timeoutMs: 20 * 60e3,
  fetch: () => paged(async n => parse(await getJson(`${URL_}&amount=${PAGE}&page=${n}`, 'GameDistribution'), (n - 1) * PAGE),
    { max: knob('GD_MAX_PAGES'), concurrency: 3, delayMs: 200, budgetMs: 15 * 60e3, name: 'gamedistribution' }),
};
