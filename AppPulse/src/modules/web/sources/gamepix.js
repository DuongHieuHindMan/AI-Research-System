// GamePix public JSON feed (feeds.gamepix.com/v2/json, sid=1): quality-ordered, 96 per page, 207 pages = ~19.8k games (2026-12).
// Per-game numbers: quality_score only (0-1, GamePix's own). APPPULSE_WEB_GAMEPIX_MAX_PAGES caps the crawl. robots.txt: only /cdn-cgi/.
import { getJson, knob, paged, row, toIsoDay } from '../util.js';

const PAGE = 96; // the feed accepts 12, 24, 48 or 96

export function parse(feed, offset = 0) {
  if (!Array.isArray(feed?.items)) throw new Error('GamePix: feed không có items (cấu trúc đổi?)');
  return feed.items.map((g, idx) => row('gamepix', {
    id: `px:${g.id}`,
    title: String(g.title || '').trim(),
    genre: String(g.category || 'HTML5').replace(/^./, c => c.toUpperCase()),
    platform: `HTML5 · ${g.orientation === 'portrait' ? 'Dọc' : 'Ngang'}`,
    thumbnail: g.banner_image || g.image || '',
    play_url: g.url || '',
    store_url: `https://www.gamepix.com/play/${g.namespace}`,
    released: toIsoDay(g.date_published),
    rank: offset + idx + 1,
    tags: [g.category, g.orientation].filter(Boolean),
    screenshots: g.banner_image ? [g.banner_image] : [],
    stats: g.quality_score != null ? { quality: [Math.round(g.quality_score * 1000) / 10, 'exact'] } : {},
  })).filter(x => x.title);
}

export default {
  id: 'gamepix',
  label: 'GamePix (feed công khai)',
  short: 'GamePix',
  order: 60,
  timeoutMs: 20 * 60e3,
  fetch: () => paged(async n => parse(await getJson(`https://feeds.gamepix.com/v2/json?sid=1&order=quality&pagination=${PAGE}&page=${n}`, 'GamePix'), (n - 1) * PAGE),
    { max: knob('GAMEPIX_MAX_PAGES'), concurrency: 3, delayMs: 200, budgetMs: 15 * 60e3, name: 'gamepix' }),
};
