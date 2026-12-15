// GameMonetize public feed (gamemonetize.com/feed.php?format=0): 100 per page, newest first, no per-game numbers.
// Cloudflare answers 429 (code 1015) after a burst, so pages are read one per 1.2 s and a 429 mid-crawl keeps the pages read.
// Default 100 pages (10k games): a full crawl did not finish in 30 min behind the rate limit (2026-12); APPPULSE_WEB_GAMEMONETIZE_MAX_PAGES raises it. robots.txt: no disallow.
import { getJson, knob, paged, row } from '../util.js';

const PAGE = 100;
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parse(arr, offset = 0) {
  if (!Array.isArray(arr)) throw new Error('GameMonetize: feed không phải mảng (cấu trúc đổi?)');
  return arr.map((g, idx) => row('gamemonetize', {
    id: `gm:${g.id}`,
    title: String(g.title || '').trim(),
    genre: g.category || 'HTML5',
    thumbnail: g.thumb || '',
    play_url: g.url || '',
    store_url: `https://gamemonetize.com/${slug(String(g.title || ''))}-game`,
    rank: offset + idx + 1,
    ranked: false,
    tags: String(g.tags || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 6),
    screenshots: g.thumb ? [g.thumb] : [],
    description: String(g.description || g.instructions || '').trim(),
  })).filter(x => x.title);
}

export default {
  id: 'gamemonetize',
  label: 'GameMonetize (feed công khai)',
  short: 'GameMonetize',
  order: 70,
  timeoutMs: 30 * 60e3,
  fetch: () => paged(async n => parse(await getJson(`https://gamemonetize.com/feed.php?format=0&num=${PAGE}&page=${n}`, 'GameMonetize'), (n - 1) * PAGE),
    { max: knob('GAMEMONETIZE_MAX_PAGES', 100), budgetMs: 10 * 60e3, delayMs: 1200, name: 'gamemonetize' }),
};
