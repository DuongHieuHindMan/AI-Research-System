// Which games the listed KOL / review channels talk about: RSS of every channel (keyless; entries carry <media:statistics views>),
// videos of the last 14 days matched to catalog game titles (./match.js). Views are the RSS snapshot at sync time.
import { listChannels } from '../channels.js';
import { matchGame } from '../match.js';
import { catalogKeys, popularKeys } from '../supply.js';
import { decodeXml, getText, sleep, tagText } from '../util.js';

const WINDOW_DAYS = 14;
const WORKERS = Number(process.env.APPPULSE_TRENDS_REVIEW_WORKERS) || 6;

/** Channel RSS -> [{ id, title, published, views, url, channel }]; throws when the feed is not an Atom feed with entries' shape. */
export function parseFeed(xml) {
  if (!/<feed[\s>]/.test(xml)) throw new Error('youtube-reviews: RSS không phải Atom (YouTube đổi định dạng?)');
  const channel = decodeXml(xml.match(/<author>\s*<name>([^<]*)/)?.[1]);
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, b]) => {
    const id = tagText(b, 'yt:videoId'), title = tagText(b, 'title'), published = tagText(b, 'published');
    if (!id || !title || !published) throw new Error('youtube-reviews: entry thiếu videoId/title/published');
    return { id, title, published, views: Number(b.match(/<media:statistics views="(\d+)"/)?.[1] ?? 0), url: `https://www.youtube.com/watch?v=${id}`, channel };
  });
}

export default {
  id: 'youtube-reviews',
  label: 'YouTube review/KOL (RSS)',
  kind: 'stream',
  order: 73,
  timeoutMs: 300000,
  async fetch({ db }) {
    const t0 = Date.now();
    const keys = new Set(catalogKeys()), popular = new Set(popularKeys());
    // games people stream are real, popular games even when no store catalog row carries the name
    try { for (const r of db.prepare("SELECT DISTINCT game_key FROM stream_stats WHERE source IN ('twitchtracker', 'kick') AND viewers >= 50").all()) { keys.add(r.game_key); popular.add(r.game_key); } } catch { /* table not created yet */ }
    if (keys.size < 50) return { items: [], disabled: 'chưa có danh mục game để so khớp (sync Steam/Console/Mobile trước)', report: [{ source: 'YouTube review', count: 0, error: null, note: 'disabled: empty catalog' }] };
    const channels = listChannels();
    const since = Date.now() - WINDOW_DAYS * 86400e3;
    const items = [], failed = [];
    let seenVideos = 0, i = 0;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      while (i < channels.length) {
        const ch = channels[i++];
        try {
          for (const v of parseFeed(await getText(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`, { timeoutMs: 15000 })).slice(0, 15)) {
            seenVideos++;
            if (Date.parse(v.published) < since) continue;
            const m = matchGame(v.title, keys, c => popular.has(c));
            if (m) items.push({ ...v, channel: ch.name, channel_id: ch.id, group: ch.group, game_key: m.key });
          }
        } catch (err) { failed.push(`${ch.name}: ${err.message}`); }
        await sleep(150);
      }
    }));
    if (failed.length > channels.length / 2) throw new Error(`youtube-reviews: ${failed.length}/${channels.length} kênh lỗi (${failed[0]})`);
    return { items, report: [{ source: 'YouTube review', count: items.length, error: null, requests: channels.length, ms: Date.now() - t0, note: `${channels.length - failed.length}/${channels.length} kênh, ${seenVideos} video, ${items.length} video khớp game${failed.length ? `; lỗi: ${failed.slice(0, 3).join('; ')}` : ''}` }] };
  },
};
