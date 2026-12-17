// Kick (keyless JSON the site itself loads; robots.txt allows /): viewers per category (game) and the top live streamers of the biggest ones.
// Viewer numbers are Kick's own counters. The livestream list is the English-language feed (/stream/livestreams/en).
import { getJson, sleep } from '../util.js';

const GAP_MS = Number(process.env.APPPULSE_TRENDS_KICK_GAP_MS) || 700;
const GAME_PAGES = Number(process.env.APPPULSE_TRENDS_KICK_GAMES) || 25;
const MAX_PAGES = Number(process.env.APPPULSE_TRENDS_KICK_MAX_PAGES) || 100;
const MIN_VIEWERS = Number(process.env.APPPULSE_TRENDS_KICK_MIN_VIEWERS) || 5; // pages are sorted by viewers; below this a category is noise (page 10 of ~580 already ends at 4)
const JSON_H = { headers: { accept: 'application/json' }, timeoutMs: 20000 };

/** subcategories page -> { rows: [{ id, name, slug, viewers }], last }; only the "Games" top category (IRL, Gambling, … are not games). */
export function parseSubcategories(json) {
  if (!Array.isArray(json?.data) || typeof json.last_page !== 'number') throw new Error('kick: subcategories đổi định dạng');
  const rows = json.data.map(c => {
    if (typeof c.name !== 'string' || typeof c.slug !== 'string' || typeof c.viewers !== 'number') throw new Error('kick: subcategory thiếu name/slug/viewers');
    return { id: c.id, name: c.name, slug: c.slug, viewers: c.viewers, top: c.category?.name };
  });
  return { rows, last: json.last_page };
}

/** livestreams page -> [{ name, url, viewers, title }] */
export function parseStreams(json) {
  if (!Array.isArray(json?.data)) throw new Error('kick: livestreams đổi định dạng');
  return json.data.map(s => {
    const slug = s.channel?.slug, name = s.channel?.user?.username ?? slug;
    if (!slug || typeof s.viewer_count !== 'number') throw new Error('kick: livestream thiếu channel/viewer_count');
    return { name, url: `https://kick.com/${slug}`, viewers: s.viewer_count, title: s.session_title ?? '' };
  });
}

export default {
  id: 'kick',
  label: 'Kick',
  kind: 'stream',
  streamKind: 'exact',
  order: 71,
  timeoutMs: 240000,
  async fetch() {
    const t0 = Date.now(), notes = [];
    let requests = 0;
    const all = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { rows, last } = parseSubcategories(await getJson(`https://kick.com/api/v1/subcategories?limit=100&page=${page}`, JSON_H));
      requests++;
      all.push(...rows.filter(r => r.viewers >= MIN_VIEWERS));
      if (page >= last || !rows.length || rows.at(-1).viewers < MIN_VIEWERS) break;
      await sleep(GAP_MS);
    }
    const games = all.filter(r => r.top === 'Games');
    if (!games.length) throw new Error('kick: không có game nào đang có người xem');
    const items = games.map(g => ({ game: g.name, viewers: g.viewers, hours: null, channels: null, extra: { slug: g.slug, url: `https://kick.com/category/${g.slug}` } }));
    for (const g of items.slice(0, GAME_PAGES)) {
      try { g.extra.streamers = parseStreams(await getJson(`https://kick.com/stream/livestreams/en?subcategory=${encodeURIComponent(g.extra.slug)}&sort=desc&limit=8`, JSON_H)).slice(0, 8); requests++; } catch (err) { notes.push(`${g.extra.slug}: ${err.message}`); }
      await sleep(GAP_MS);
    }
    return { items, report: [{ source: 'Kick', count: items.length, error: null, requests, ms: Date.now() - t0, ...(notes.length ? { note: notes.join('; ') } : {}) }] };
  },
};
