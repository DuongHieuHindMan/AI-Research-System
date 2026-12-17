// Y8: the cards of /new/games?order=popularity&page=N (72 per page, the markup the site's own pager loads). The site answers
// 404 from page ~10, so ~700 games (2026-12). Each card has the id, labels (genres), thumbnail and a 0-10 rating.
// APPPULSE_WEB_Y8_MAX_PAGES caps the crawl. robots.txt disallows /search, /ajax/, /users and a few script paths.
import { getText, knob, paged, row } from '../util.js';

const attr = (s, name) => s.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? '';

export function parse(html, offset = 0) {
  const cards = html.match(/<li id="item_\d+"[\s\S]*?<\/li>/g) ?? [];
  if (!cards.length && !/items_container/.test(html)) throw new Error('Y8: không thấy danh sách game (cấu trúc đổi?)');
  return cards.map((c, idx) => {
    const url = c.match(/<a [^>]*href="(https:\/\/www\.y8\.com\/games\/[^"]+)"/)?.[1] ?? '';
    const labels = attr(c, 'data-label-ids').split(',').map(x => x.trim()).filter(Boolean);
    const img = (attr(c, 'data-src') || '').replace(/&amp;/g, '&');
    const rating = Number(c.match(/class="item__rating">\s*([\d.]+)/)?.[1]);
    return row('y8', {
      id: `y8:${attr(c, 'data-item-id') || url.split('/').pop()}`,
      title: (c.match(/class="item__title[^"]*">([^<]*)/)?.[1] ?? attr(c, 'aria-label')).replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim(),
      genre: labels.find(l => !/^(\d+ Players?|3D|2D)$/i.test(l)) || 'HTML5',
      thumbnail: img, play_url: url, store_url: url,
      rank: offset + idx + 1, tags: labels.slice(0, 6), screenshots: img ? [img] : [],
      stats: Number.isFinite(rating) ? { rating: [rating * 10, 'exact'] } : {},
    });
  }).filter(x => x.title && x.play_url);
}

export default {
  id: 'y8',
  label: 'Y8 Games',
  order: 80,
  timeoutMs: 5 * 60e3,
  fetch: () => paged(async n => parse(await getText(`https://www.y8.com/new/games?order=popularity&page=${n}`), (n - 1) * 72),
    { max: knob('Y8_MAX_PAGES'), delayMs: 1000, name: 'y8' }),
};
