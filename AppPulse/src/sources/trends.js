// Free public Google Trends & YouTube Gaming Video sources (100% free, zero API key needed).
// - Google Trends Daily Trending RSS (VN, US, JP, KR, GB) + Google Gaming Autocomplete Trends
// - YouTube Gaming Trending (ytInitialData) + YouTube Gaming Channel RSS feeds (IGN, PlayStation, Nintendo, Xbox, GameSpot)

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const GAMING_KEYWORDS_RE = /\b(game|gaming|steam|playstation|ps5|ps4|xbox|nintendo|switch|roblox|minecraft|fortnite|valorant|league of legends|lol|genshin|honkai|pubg|free fire|lien quan|liên quân|mobile legends|gta|pokemon|pokémon|zelda|mario|elden ring|call of duty|fifa|fc 2[4-7]|esport|esports|twitch|indie|rpg|moba|fps|anime|gacha|wechat|steamdb|trailer|gameplay|arcade|puzzle|clash|brawl stars|candy crush|monopoly|subwaysurf|capybara|whiteout)\b/i;

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function tagText(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

function parseTrafficNum(str) {
  if (!str) return 0;
  const s = String(str).replace(/[+,\s]/g, '').toUpperCase();
  const m = s.match(/^([\d.]+)([KMB]?)$/);
  if (!m) return 0;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(Number(m[1]) * mult);
}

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

/**
 * Fetches Google Trends Daily Trending Searches RSS across key geos.
 */
export async function fetchGoogleTrends(geos = ['VN', 'US', 'JP', 'KR', 'GB']) {
  const rows = [];
  const report = [];

  await Promise.all(geos.map(async geo => {
    const code = geo.toUpperCase();
    try {
      const url = `https://trends.google.com/trending/rss?geo=${encodeURIComponent(code)}`;
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xml = await r.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
      let count = 0;
      items.forEach((m, idx) => {
        const b = m[1];
        const keyword = tagText(b, 'title');
        if (!keyword) return;
        const traffic = tagText(b, 'ht:approx_traffic') || '100+';
        const picture = tagText(b, 'ht:picture');
        const picSource = tagText(b, 'ht:picture_source');
        const pubDate = tagText(b, 'pubDate');
        const newsTitle = tagText(b, 'ht:news_item_title');
        const newsUrl = tagText(b, 'ht:news_item_url');
        const newsSource = tagText(b, 'ht:news_item_source') || picSource;
        const isGaming = GAMING_KEYWORDS_RE.test(`${keyword} ${newsTitle}`);
        rows.push({
          id: `gt:${code}:${idx + 1}:${keyword.slice(0, 40)}`,
          source: 'google_trends',
          geo: code,
          keyword,
          traffic,
          traffic_num: parseTrafficNum(traffic),
          is_gaming: isGaming ? 1 : 0,
          rank: idx + 1,
          picture,
          news_title: newsTitle,
          news_url: newsUrl || `https://trends.google.com/trends/explore?q=${encodeURIComponent(keyword)}&geo=${code}`,
          news_source: newsSource,
          published_at: pubDate ? new Date(Date.parse(pubDate) || Date.now()).toISOString() : new Date().toISOString(),
        });
        count++;
      });
      report.push({ source: `Google Trends ${code}`, count, error: null });
    } catch (err) {
      report.push({ source: `Google Trends ${code}`, count: 0, error: err.message });
    }
  }));

  // Also fetch real-time Google Search Suggest for Gaming Trends (VN & EN)
  const seeds = [
    { geo: 'VN', q: 'game mobile hot ' },
    { geo: 'US', q: 'best new game 2026 ' },
    { geo: 'US', q: 'trending steam game ' },
  ];
  await Promise.all(seeds.map(async s => {
    try {
      const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(s.q)}`, {
        headers: { 'user-agent': UA },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) return;
      const arr = await r.json();
      const suggestions = Array.isArray(arr?.[1]) ? arr[1].slice(0, 6) : [];
      suggestions.forEach((kw, idx) => {
        rows.push({
          id: `gs:${s.geo}:${s.q.trim()}:${idx}`,
          source: 'google_suggest',
          geo: s.geo,
          keyword: String(kw),
          traffic: 'Hot Query',
          traffic_num: 5000 - idx * 300,
          is_gaming: 1,
          rank: idx + 1,
          picture: '',
          news_title: `Gợi ý tìm kiếm Google (${s.q.trim()})`,
          news_url: `https://www.google.com/search?q=${encodeURIComponent(kw)}`,
          news_source: 'Google Search Suggest',
          published_at: new Date().toISOString(),
        });
      });
    } catch { /* ignore */ }
  }));

  return { rows, report };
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

/**
 * Fetches live YouTube Gaming Trending + Mobile Game Trailers + Official Gaming Channel RSS.
 */
export async function fetchYouTubeGaming() {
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

