// Douyin hot search billboard (China's TikTok). Keyless JSON from the share domain; the www.douyin.com list needs signed headers.
import { eachGeo, getJson } from '../util.js';

export function parseDouyin(json) {
  const list = json?.word_list;
  if (json?.status_code !== 0 || !Array.isArray(list)) throw new Error('douyin: thiếu word_list (API đổi định dạng?)');
  const rows = list.filter(i => i?.word).map((i, idx) => ({
    geo: 'CN', term: String(i.word), rank: idx + 1,
    score: Number(i.hot_value) || null, score_label: i.hot_value ? `${Number(i.hot_value).toLocaleString('en-US')} nhiệt` : '',
    url: `https://www.douyin.com/search/${encodeURIComponent(i.word)}`,
  }));
  if (!rows.length) throw new Error('douyin: danh sách rỗng');
  return rows;
}

export default {
  id: 'douyin',
  label: 'Douyin',
  order: 30,
  timeoutMs: 30000,
  async fetch() {
    return eachGeo('Douyin', ['CN'], async () => parseDouyin(await getJson('https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/')));
  },
};
