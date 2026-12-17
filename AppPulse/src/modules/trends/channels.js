// The curated YouTube channel list (channels.json, ids verified against the channel page + RSS) plus the admin overrides in setting `trends_channels` { add: [], remove: [] }.
import fs from 'node:fs';
import { getSetting, setSetting } from '../../db.js';
import { getText, UA } from './util.js';

const base = JSON.parse(fs.readFileSync(new URL('./channels.json', import.meta.url), 'utf8')).channels;
export const GROUPS = { review: 'Review & tin game toàn cầu', indie: 'Indie / roguelike', mobile: 'Mobile game', streamer: 'KOL / streamer (YouTube)', vn: 'Việt Nam', custom: 'Thêm thủ công' };

export function listChannels() {
  const o = getSetting('trends_channels', { add: [], remove: [] });
  const gone = new Set(o.remove ?? []);
  const seen = new Set();
  return [...base, ...(o.add ?? [])].filter(c => !gone.has(c.id) && !seen.has(c.id) && seen.add(c.id));
}

/** "@handle" | channel URL | UC id -> { id, name, handle } confirmed against the channel page and its RSS feed; throws when not verifiable. */
export async function resolveChannel(input) {
  const s = String(input ?? '').trim();
  let id = s.match(/(?:^|\/channel\/)(UC[\w-]{22})(?:[/?#]|$)/)?.[1];
  const handle = id ? '' : (s.match(/youtube\.com\/@([^/?#\s]+)/)?.[1] ?? s.replace(/^@/, '')).trim();
  if (!id) {
    if (!/^[\w.\-%]{3,60}$/.test(handle)) throw new Error('Handle/URL YouTube không hợp lệ');
    const page = await getText(`https://www.youtube.com/@${handle}`, { headers: { 'accept-language': 'en-US,en;q=0.9', cookie: 'CONSENT=YES+1; SOCS=CAI' } });
    id = page.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ?? page.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
    if (!id) throw new Error('Không tìm thấy channelId trên trang kênh');
  }
  const xml = await getText(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  if (!/<entry>/.test(xml)) throw new Error('Kênh không có video trong RSS');
  const name = xml.match(/<title>([^<]*)<\/title>/)?.[1]?.replace(/&amp;/g, '&').trim() || handle || id;
  return { id, name, handle };
}

export async function addChannel(input, group = 'custom') {
  const c = { ...(await resolveChannel(input)), group: GROUPS[group] ? group : 'custom', region: 'custom', verified_at: new Date().toISOString().slice(0, 10) };
  const o = getSetting('trends_channels', { add: [], remove: [] });
  setSetting('trends_channels', { add: [...(o.add ?? []).filter(x => x.id !== c.id), c], remove: (o.remove ?? []).filter(id => id !== c.id) });
  return c;
}

export function removeChannel(id) {
  const o = getSetting('trends_channels', { add: [], remove: [] });
  setSetting('trends_channels', { add: (o.add ?? []).filter(x => x.id !== id), remove: [...new Set([...(o.remove ?? []), id])] });
}
export { UA };
