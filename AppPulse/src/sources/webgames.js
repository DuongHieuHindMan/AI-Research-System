// Free public Web Game sources: GameDistribution HTML5 Catalog + FreeToGame Browser API + itch.io Web RSS.
// 100% free, zero API key needed.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tagText(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

function toIsoDay(str) {
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-CA');
}

async function fetchGameDistribution(amount = 40) {
  const url = `https://catalog.api.gamedistribution.com/api/v2.0/rss/All/?collection=All&categories=All&tags=All&subType=all&type=all&mobile=all&rewarded=all&amount=${amount}&page=1&format=json`;
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`GameDistribution HTTP ${r.status}`);
  const arr = await r.json();
  if (!Array.isArray(arr)) return [];
  return arr.map((g, idx) => {
    const id = `gd:${g.Md5 || idx}`;
    const thumb = Array.isArray(g.Asset) ? (g.Asset.find(a => a.includes('512x384')) || g.Asset[0] || '') : '';
    const genres = Array.isArray(g.Category) ? g.Category : g.Category ? [g.Category] : ['HTML5'];
    const tags = Array.isArray(g.Tag) ? g.Tag.slice(0, 6) : [];
    return {
      id,
      source: 'gamedistribution',
      title: String(g.Title || '').trim(),
      developer: g.Company || 'GameDistribution Studio',
      genre: genres[0] || 'Casual',
      platform: g.Mobile ? 'HTML5 · Mobile Web' : 'HTML5 · Browser',
      thumbnail: thumb,
      play_url: g.Url || '',
      store_url: g.Url || '',
      released: null,
      rank: idx + 1,
      tags,
      screenshots: Array.isArray(g.Asset) ? g.Asset.slice(0, 4) : [],
      description: String(g.Description || g.Instructions || '').trim(),
    };
  }).filter(x => x.title);
}

async function fetchFreeToGameBrowser(limit = 50) {
  const url = 'https://www.freetogame.com/api/games?platform=browser&sort-by=popularity';
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`FreeToGame HTTP ${r.status}`);
  const arr = await r.json();
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, limit).map((g, idx) => ({
    id: `ftg:${g.id}`,
    source: 'freetogame',
    title: String(g.title || '').trim(),
    developer: String(g.developer || g.publisher || 'Unknown').trim(),
    genre: String(g.genre || 'Browser').trim(),
    platform: String(g.platform || 'Web Browser').trim(),
    thumbnail: g.thumbnail || '',
    play_url: g.game_url || g.freetogame_profile_url || '',
    store_url: g.freetogame_profile_url || g.game_url || '',
    released: toIsoDay(g.release_date),
    rank: idx + 1,
    tags: [g.genre, 'Free-to-Play', g.publisher].filter(Boolean).slice(0, 4),
    screenshots: g.thumbnail ? [g.thumbnail] : [],
    description: String(g.short_description || '').trim(),
  })).filter(x => x.title);
}

async function fetchItchWebFeed(feed = 'popular') {
  const url = `https://itch.io/games/${feed}/platform-web.xml`;
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`itch.io HTTP ${r.status}`);
  const xml = await r.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  return items.slice(0, 30).map((m, idx) => {
    const block = m[1];
    const rawTitle = tagText(block, 'title');
    // itch.io titles look like "Game Name [Free] [Action]"
    const title = rawTitle.replace(/\s*\[[^\]]+\]/g, '').trim() || rawTitle;
    const bracketTags = [...rawTitle.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]);
    const link = tagText(block, 'link');
    const pubDate = toIsoDay(tagText(block, 'pubDate'));
    const imgMatch = block.match(/<imageurl>([^<]+)<\/imageurl>/i) || block.match(/<img[^>]+src="([^"]+)"/i);
    const thumb = imgMatch ? imgMatch[1].replace(/&amp;/g, '&') : '';
    const desc = tagText(block, 'description');
    const authorMatch = link.match(/^https:\/\/([^.]+)\.itch\.io\//i);
    const dev = authorMatch ? authorMatch[1] : 'itch.io Indie';
    const genre = bracketTags.find(t => !/^(free|\$|windows|macos|linux|web|android|ios)/i.test(t)) || 'Indie Web';
    return {
      id: `itch:${link.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80)}`,
      source: 'itch',
      title,
      developer: dev,
      genre,
      platform: 'WebGL · HTML5',
      thumbnail: thumb,
      play_url: link,
      store_url: link,
      released: pubDate,
      rank: idx + 1,
      tags: [...new Set([feed === 'popular' ? 'Popular' : 'New', ...bracketTags])].slice(0, 5),
      screenshots: thumb ? [thumb] : [],
      description: desc.slice(0, 600),
    };
  }).filter(x => x.title);
}

/**
 * Fetches Web Games across all 3 free sources in parallel.
 */
export async function fetchAllWebGames() {
  const results = [];
  const report = [];

  const jobs = [
    { key: 'gamedistribution', label: 'GameDistribution', fn: () => fetchGameDistribution(40) },
    { key: 'freetogame', label: 'FreeToGame Browser', fn: () => fetchFreeToGameBrowser(45) },
    { key: 'itch', label: 'itch.io Web Popular', fn: () => fetchItchWebFeed('popular') },
    { key: 'itch_new', label: 'itch.io Web Newest', fn: () => fetchItchWebFeed('newest') },
  ];

  const seen = new Set();
  await Promise.all(jobs.map(async j => {
    try {
      const list = await j.fn();
      let added = 0;
      for (const g of list) {
        if (seen.has(g.id)) continue;
        seen.add(g.id);
        results.push(g);
        added++;
      }
      report.push({ source: j.label, count: added, error: null });
    } catch (err) {
      report.push({ source: j.label, count: 0, error: err.message });
    }
  }));

  return { games: results, report };
}

