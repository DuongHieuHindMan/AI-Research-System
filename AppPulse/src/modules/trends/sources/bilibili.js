// Bilibili hot searches (China, young/anime/game audience). Public JSON the site's own search box loads.
// NB: api.bilibili.com/robots.txt says "Disallow: /" -> one request per sync only; disable via settings source:trends/bilibili {enabled:false}.
import { eachGeo, getJson } from '../util.js';

export function parseBilibili(json) {
  const list = json?.data?.trending?.list;
  if (json?.code !== 0 || !Array.isArray(list)) throw new Error('bilibili: thiếu data.trending.list (API đổi định dạng?)');
  const rows = list.filter(i => i?.keyword).map((i, idx) => ({
    geo: 'CN', term: String(i.show_name || i.keyword), rank: idx + 1,
    score: Number(i.heat_score) || null, score_label: i.heat_score ? `${Number(i.heat_score).toLocaleString('en-US')} nhiệt` : '',
    url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(i.keyword)}`,
  }));
  if (!rows.length) throw new Error('bilibili: danh sách rỗng');
  return rows;
}

export default {
  id: 'bilibili',
  label: 'Bilibili',
  order: 50,
  enabled: false, // robots.txt of api.bilibili.com is 'Disallow: /'; opt in via setting source:trends/bilibili {enabled:true}
  timeoutMs: 30000,
  async fetch() {
    return eachGeo('Bilibili', ['CN'], async () => parseBilibili(await getJson('https://api.bilibili.com/x/web-interface/wbi/search/square?limit=50')));
  },
};
