// Wikipedia most-viewed articles (Pageviews API, no key): what people are reading about. One language per geo.
import { eachGeo, getJson } from '../util.js';

const UA = 'AppPulse/1.0 (trend radar; local market research tool)';
// zh/en are not country-bound: zh -> TW and en -> US are the closest geo for the filter.
const LANGS = [
  { geo: 'VN', lang: 'vi' }, { geo: 'US', lang: 'en' }, { geo: 'JP', lang: 'ja' }, { geo: 'KR', lang: 'ko' },
  { geo: 'TW', lang: 'zh' }, { geo: 'ID', lang: 'id' }, { geo: 'BR', lang: 'pt' },
];
// Main page and special namespaces differ per language; they top every list.
const SKIP = /^(Main_Page|Trang_Chính|メインページ|위키백과:대문|Halaman_Utama|Wikipédia:Página_principal|Wikipedia:首页|Wikipedia:首頁|(Special|Wikipedia|Wikipédia|Especial|Đặc_biệt|特別|特殊|特别|특수|Istimewa|Portal|Help|File|Category|Template|Talk):)/;
const TOP = () => Number(process.env.APPPULSE_TRENDS_WIKI_TOP) || 200; // rows per language kept (1000 are published)

export function parseWikipedia(json, geo, lang, top = 200) {
  const arts = json?.items?.[0]?.articles;
  if (!Array.isArray(arts)) throw new Error('wikipedia: thiếu items[0].articles (API đổi định dạng?)');
  const rows = [];
  for (const a of arts) {
    if (SKIP.test(a.article)) continue;
    const term = a.article.replace(/_/g, ' ');
    rows.push({ geo, term, rank: rows.length + 1, score: a.views, score_label: `${a.views.toLocaleString('en-US')} lượt xem`, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(a.article)}` });
    if (rows.length >= top) break;
  }
  return rows;
}

const ymd = d => `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;

export default {
  id: 'wikipedia',
  label: 'Wikipedia',
  order: 70,
  timeoutMs: 90000,
  async fetch() {
    return eachGeo('Wikipedia', LANGS, async ({ geo, lang }) => {
      // yesterday is usually published; fall back one more day when it is not yet
      for (const back of [1, 2]) {
        try {
          const j = await getJson(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${lang}.wikipedia/all-access/${ymd(new Date(Date.now() - back * 86400e3))}`, { headers: { 'user-agent': UA } });
          return parseWikipedia(j, geo, lang, TOP());
        } catch (err) { if (back === 2) throw err; }
      }
    }, 200);
  },
};
