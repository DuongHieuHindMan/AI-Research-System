// YouTube Data API v3 mostPopular chart per region (needs a free YOUTUBE_API_KEY; 1 unit per region/day of the 10,000 quota).
// Terms are video titles (the API has no keyword chart); category 20 = Gaming.
import { disabledResult, eachGeo, getJson, hasEnv } from '../util.js';

const REGIONS = ['VN', 'US', 'JP', 'KR', 'TW', 'ID', 'BR'];

export function parseYoutubeApi(json, geo) {
  if (!Array.isArray(json?.items)) throw new Error(`youtube-api: thiếu items${json?.error?.message ? ` (${json.error.message})` : ''}`);
  return json.items.filter(v => v?.id && v.snippet?.title).map((v, idx) => {
    const views = Number(v.statistics?.viewCount) || null;
    return {
      geo, term: v.snippet.title, rank: idx + 1, score: views, score_label: views ? `${views.toLocaleString('en-US')} lượt xem` : '',
      category: v.snippet.categoryId === '20' ? 'Gaming' : '', is_game: v.snippet.categoryId === '20' ? 1 : 0,
      url: `https://www.youtube.com/watch?v=${v.id}`,
    };
  });
}

export default {
  id: 'youtube-api',
  label: 'YouTube (API)',
  order: 25,
  needsKey: ['YOUTUBE_API_KEY'],
  timeoutMs: 60000,
  async fetch() {
    if (!hasEnv('YOUTUBE_API_KEY')) return disabledResult('YouTube (API)', this.needsKey);
    const key = encodeURIComponent(process.env.YOUTUBE_API_KEY.trim());
    return eachGeo('YouTube', REGIONS, async geo => parseYoutubeApi(
      await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&maxResults=50&regionCode=${geo}&key=${key}`), geo));
  },
};
