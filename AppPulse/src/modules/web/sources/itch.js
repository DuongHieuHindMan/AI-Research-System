// itch.io web games: the site's own XML listings, 36 per page. Paging stops at page 200 (itch answers 404 after it), so each
// feed holds at most 7,200 games (measured 2026-12). 'popular' is ranked; 'newest' adds games popular does not list.
// APPPULSE_WEB_ITCH_MAX_PAGES caps pages per feed. robots.txt disallows only /search, /embed, /checkout.
import { knob, getText, paged, row, tagText, toIsoDay } from '../util.js';

const FEED = n => `https://itch.io/games/${n}/platform-web.xml`;

export function parse(xml, feed = 'popular', offset = 0) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m, idx) => {
    const block = m[1];
    const rawTitle = tagText(block, 'title');
    // itch.io titles look like "Game Name [Free] [Action]"
    const title = rawTitle.replace(/\s*\[[^\]]+\]/g, '').trim() || rawTitle;
    const bracketTags = [...rawTitle.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]);
    const link = tagText(block, 'link');
    const imgMatch = block.match(/<imageurl>([^<]+)<\/imageurl>/i) || block.match(/<img[^>]+src="([^"]+)"/i);
    const thumb = imgMatch ? imgMatch[1].replace(/&amp;/g, '&') : '';
    const authorMatch = link.match(/^https:\/\/([^.]+)\.itch\.io\//i);
    return row('itch', {
      id: `itch:${link.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80)}`,
      title,
      developer: authorMatch ? authorMatch[1] : 'itch.io Indie',
      genre: bracketTags.find(t => !/^(free|\$|windows|macos|linux|web|android|ios)/i.test(t)) || 'Indie Web',
      platform: 'WebGL · HTML5',
      thumbnail: thumb,
      play_url: link,
      store_url: link,
      released: toIsoDay(tagText(block, 'pubDate')),
      updated: toIsoDay(tagText(block, 'updateDate')),
      rank: offset + idx + 1,
      ranked: feed === 'popular',
      tags: [...new Set([feed === 'popular' ? 'Popular' : 'New', ...bracketTags])].slice(0, 5),
      screenshots: thumb ? [thumb] : [],
      description: tagText(block, 'description').slice(0, 600),
    });
  }).filter(x => x.title);
}

const feed = name => paged(async n => parse(await getText(`${FEED(name)}?page=${n}`), name, (n - 1) * 36),
  { max: knob('ITCH_MAX_PAGES'), concurrency: 2, delayMs: 300, budgetMs: 25 * 60e3, name: 'itch' });

// Popular and newest are one source: both write source = 'itch', so they must succeed or fail together.
export default {
  id: 'itch',
  label: 'itch.io Web (Popular + Newest)',
  short: 'itch.io',
  order: 30,
  timeoutMs: 30 * 60e3,
  async fetch() {
    const [popular, newest] = await Promise.allSettled([feed('popular'), feed('newest')]);
    if (popular.status === 'rejected' && newest.status === 'rejected') throw popular.reason;
    const seen = new Set((popular.value ?? []).map(g => g.id));
    // newest-only games rank after the popular chart
    const extra = (newest.value ?? []).filter(g => !seen.has(g.id)).map((g, i) => ({ ...g, rank: (popular.value?.length ?? 0) + i + 1 }));
    return [...(popular.value ?? []), ...extra];
  },
};
