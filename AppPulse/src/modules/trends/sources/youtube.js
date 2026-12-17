// YouTube Gaming trending page + mobile-game search + official channel RSS. Feeds the youtube_videos table.
import { UA, tagText } from '../util.js';

function parseViewCount(str) {
  if (!str) return 0;
  const raw = String(str).replace(/,/g, '').trim();
  const direct = raw.match(/(\d{3,})/);
  if (direct && !/[KMB]\b/i.test(raw)) return Number(direct[1]);
  const compact = raw.match(/([\d.]+)\s*([KMB])/i);
  if (compact) {
    const u = compact[2].toUpperCase();
    const mult = u === 'B' ? 1e9 : u === 'M' ? 1e6 : 1e3;
    return Math.round(Number(compact[1]) * mult);
  }
  return 0;
}

function extractYtInitialDataVideos(html, category, limit = 30) {
  const m = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  if (!m) return [];
  let data;
  try { data = JSON.parse(m[1]); } catch { return []; }
  const out = [];
  const seen = new Set();
  const walk = node => {
    if (!node || typeof node !== 'object' || out.length >= limit) return;
    const v = node.videoRenderer || node.gridVideoRenderer;
    if (v?.videoId && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      const title = v.title?.runs?.map(r => r.text).join('') || v.title?.simpleText || '';
      const channel = v.ownerText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || 'YouTube Gaming';
      const viewsText = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || v.viewCountText?.runs?.map(r => r.text).join('') || '';
      const published = v.publishedTimeText?.simpleText || '';
      const duration = v.lengthText?.simpleText || (viewsText.toLowerCase().includes('watching') ? 'LIVE' : '');
      const thumb = `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
      if (title) {
        out.push({
          id: v.videoId,
          title,
          channel,
          category,
          views_text: viewsText || 'Trending',
          views_num: parseViewCount(viewsText),
          published_text: published || 'Recent',
          duration,
          thumbnail: thumb,
          url: `https://www.youtube.com/watch?v=${v.videoId}`,
        });
      }
    }
    for (const child of Object.values(node)) walk(child);
  };
  walk(data);
  return out;
}

const YT_GAMING_CHANNELS = [
  { id: 'UCKy1dAqELo0zrOtPkf0eTMw', name: 'IGN', category: 'Trailers & News' },
  { id: 'UC-2Y8dQb0S6DtpxNgAKoJKA', name: 'PlayStation', category: 'Console Trailers' },
  { id: 'UCGIY_O-8vW4rfX98KlMkvRg', name: 'Nintendo of America', category: 'Console Trailers' },
  { id: 'UCjBp_7RuDBUYbd1LegWEJ8g', name: 'Xbox', category: 'Console Trailers' },
  { id: 'UCbu2SsF-Or3Rsn3NxqODImw', name: 'GameSpot', category: 'Trailers & News' },
];

async function fetchYouTubeChannelRss(ch) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(ch.id)}`;
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) return [];
  const xml = await r.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)];
  return entries.slice(0, 6).map(m => {
    const b = m[1];
    const vid = tagText(b, 'yt:videoId');
    const title = tagText(b, 'title');
    const pub = tagText(b, 'published').slice(0, 10);
    const viewsM = b.match(/views="(\d+)"/);
    const viewsNum = viewsM ? Number(viewsM[1]) : 0;
    if (!vid || !title) return null;
    return {
      id: vid,
      title,
      channel: ch.name,
      category: ch.category,
      views_text: viewsNum ? `${viewsNum.toLocaleString('en-US')} views` : 'New Video',
      views_num: viewsNum,
      published_text: pub || 'Recent',
      duration: '',
      thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${vid}`,
    };
  }).filter(Boolean);
}

async function fetchYouTubeGaming() {
  const videos = [];
  const seen = new Set();
  const report = [];

  const add = list => {
    let added = 0;
    for (const v of list) {
      if (!v?.id || seen.has(v.id)) continue;
      seen.add(v.id);
      videos.push(v);
      added++;
    }
    return added;
  };

  // 1. YouTube Gaming Trending
  try {
    const r = await fetch('https://www.youtube.com/gaming/trending', {
      headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    const list = extractYtInitialDataVideos(html, 'YouTube Gaming Trending', 35);
    const n = add(list);
    report.push({ source: 'YouTube Gaming Trending', count: n, error: null });
  } catch (err) {
    report.push({ source: 'YouTube Gaming Trending', count: 0, error: err.message });
  }

  // 2. YouTube Mobile Game Gameplay / Trailers search
  try {
    const r = await fetch('https://www.youtube.com/results?search_query=new+mobile+game+gameplay+trailer+2026&sp=CAMSAhAB', {
      headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) {
      const html = await r.text();
      const list = extractYtInitialDataVideos(html, 'Mobile Game Trailers', 15);
      const n = add(list);
      report.push({ source: 'YouTube Mobile Game Trailers', count: n, error: null });
    }
  } catch (err) {
    report.push({ source: 'YouTube Mobile Game Trailers', count: 0, error: err.message });
  }

  // 3. Official Gaming Channels RSS (IGN, PS, Nintendo, Xbox, GameSpot)
  let rssCount = 0;
  await Promise.all(YT_GAMING_CHANNELS.map(async ch => {
    try {
      const list = await fetchYouTubeChannelRss(ch);
      rssCount += add(list);
    } catch { /* ignore */ }
  }));
  report.push({ source: 'YouTube Official Channels RSS', count: rssCount, error: null });

  return { videos, report };
}

export default {
  id: 'youtube',
  label: 'YouTube Gaming',
  order: 20,
  async fetch() {
    const { videos, report } = await fetchYouTubeGaming();
    return { items: videos, report };
  },
};
