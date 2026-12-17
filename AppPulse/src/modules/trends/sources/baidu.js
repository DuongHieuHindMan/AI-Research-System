// Baidu realtime hot search (China), top.baidu.com board API. Keyless JSON; the `pc` platform carries hotScore.
import { eachGeo, getJson } from '../util.js';

export function parseBaidu(json) {
  const cards = json?.data?.cards;
  if (json?.success !== true || !Array.isArray(cards)) throw new Error('baidu: phản hồi không có data.cards (API đổi định dạng?)');
  const list = cards[0]?.content;
  const items = Array.isArray(list?.[0]?.content) ? list[0].content : list;
  const rows = (items ?? []).filter(i => i?.word).map((i, idx) => ({
    geo: 'CN', term: String(i.word), rank: idx + 1,
    score: Number(i.hotScore) || null, score_label: i.hotScore ? `${Number(i.hotScore).toLocaleString('en-US')} nhiệt` : '',
    url: i.rawUrl || i.url || `https://www.baidu.com/s?wd=${encodeURIComponent(i.word)}`,
  }));
  if (!rows.length) throw new Error('baidu: danh sách rỗng');
  return rows;
}

export default {
  id: 'baidu',
  label: 'Baidu',
  order: 40,
  timeoutMs: 30000,
  async fetch() {
    return eachGeo('Baidu', ['CN'], async () => parseBaidu(await getJson('https://top.baidu.com/api/board?platform=pc&tab=realtime')));
  },
};
