// Google Trends daily trending RSS (5 geos) + Google Search Suggest gaming seeds. Feeds the google_trends table.
import { UA, tagText } from '../util.js';

const GAMING_KEYWORDS_RE = /\b(game|gaming|steam|playstation|ps5|ps4|xbox|nintendo|switch|roblox|minecraft|fortnite|valorant|league of legends|lol|genshin|honkai|pubg|free fire|lien quan|liên quân|mobile legends|gta|pokemon|pokémon|zelda|mario|elden ring|call of duty|fifa|fc 2[4-7]|esport|esports|twitch|indie|rpg|moba|fps|anime|gacha|wechat|steamdb|trailer|gameplay|arcade|puzzle|clash|brawl stars|candy crush|monopoly|subwaysurf|capybara|whiteout)\b/i;

function parseTrafficNum(str) {
  if (!str) return 0;
  const s = String(str).replace(/[+,\s]/g, '').toUpperCase();
  const m = s.match(/^([\d.]+)([KMB]?)$/);
  if (!m) return 0;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(Number(m[1]) * mult);
}

async function fetchGoogleTrends(geos) {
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

export default {
  id: 'google-trends',
  label: 'Google Trends',
  order: 10,
  // A geo that fails is reported in `report` but does not fail the source; only an empty result keeps old rows.
  async fetch() {
    const { rows, report } = await fetchGoogleTrends(['VN', 'US', 'JP', 'KR', 'GB']);
    return { items: rows, report };
  },
};
