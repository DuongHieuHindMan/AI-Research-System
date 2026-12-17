// TikTok mini-game chart (引力引擎 rank.gravity-engine.com, top 20 of the day). The only keyless TikTok signal:
// Creative Center's hashtag API is signed + deprecated, www.tiktok.com/discover ships no list.
import { eachGeo, getText } from '../util.js';

export function parseGravity(html, base, charts) {
  const raw = html.match(/<script id="rank-initial-state"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw new Error('gravity-engine: thiếu rank-initial-state (site đổi định dạng?)');
  const ranks = JSON.parse(raw).ranks;
  if (!Array.isArray(ranks)) throw new Error('gravity-engine: thiếu ranks');
  const rows = [];
  const seen = new Set();
  for (const type of charts) {
    const chart = ranks.find(r => r.type === type);
    if (!chart?.data?.list) throw new Error(`gravity-engine: thiếu bảng ${type}`);
    for (const it of chart.data.list) {
      const term = it?.app_info?.app_name;
      if (!term || seen.has(term)) continue;
      seen.add(term);
      rows.push({ term, rank: it.ranking, score: null, score_label: chart.title, category: chart.title, is_game: 1, url: base });
    }
  }
  if (!rows.length) throw new Error('gravity-engine: bảng rỗng');
  return rows;
}

export default {
  id: 'tiktok-games',
  label: 'TikTok mini game',
  order: 35,
  timeoutMs: 30000,
  async fetch() {
    const base = 'https://rank.gravity-engine.com/tiktok/day/';
    return eachGeo('TikTok mini game', ['WW'], async geo => parseGravity(await getText(base), base, ['tiktok_minigame']).map(r => ({ ...r, geo })));
  },
};
