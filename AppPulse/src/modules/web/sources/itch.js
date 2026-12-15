import { tagText, toIsoDay, UA } from '../util.js';

async function feed(name) {
  const r = await fetch(`https://itch.io/games/${name}/platform-web.xml`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`itch.io HTTP ${r.status}`);
  const xml = await r.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 30).map((m, idx) => {
    const block = m[1];
    const rawTitle = tagText(block, 'title');
    // itch.io titles look like "Game Name [Free] [Action]"
    const title = rawTitle.replace(/\s*\[[^\]]+\]/g, '').trim() || rawTitle;
    const bracketTags = [...rawTitle.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]);
    const link = tagText(block, 'link');
    const imgMatch = block.match(/<imageurl>([^<]+)<\/imageurl>/i) || block.match(/<img[^>]+src="([^"]+)"/i);
    const thumb = imgMatch ? imgMatch[1].replace(/&amp;/g, '&') : '';
    const authorMatch = link.match(/^https:\/\/([^.]+)\.itch\.io\//i);
    return {
      id: `itch:${link.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80)}`,
      source: 'itch',
      title,
      developer: authorMatch ? authorMatch[1] : 'itch.io Indie',
      genre: bracketTags.find(t => !/^(free|\$|windows|macos|linux|web|android|ios)/i.test(t)) || 'Indie Web',
      platform: 'WebGL · HTML5',
      thumbnail: thumb,
      play_url: link,
      store_url: link,
      released: toIsoDay(tagText(block, 'pubDate')),
      rank: idx + 1,
      tags: [...new Set([name === 'popular' ? 'Popular' : 'New', ...bracketTags])].slice(0, 5),
      screenshots: thumb ? [thumb] : [],
      description: tagText(block, 'description').slice(0, 600),
    };
  }).filter(x => x.title);
}

// Popular and newest are one source: both write source = 'itch', so they must succeed or fail together.
export default {
  id: 'itch',
  label: 'itch.io Web (Popular + Newest)',
  order: 30,
  async fetch() {
    const [popular, newest] = await Promise.allSettled([feed('popular'), feed('newest')]);
    if (popular.status === 'rejected' && newest.status === 'rejected') throw popular.reason;
    const seen = new Set();
    return [...(popular.value ?? []), ...(newest.value ?? [])].filter(g => !seen.has(g.id) && seen.add(g.id));
  },
};
