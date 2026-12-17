// Weibo hot search (China). weibo.com itself answers 403, so this reads the tophub.today aggregator page (no robots.txt there).
import { decodeHtml, eachGeo, getText, parseCount } from '../util.js';

export function parseTophubWeibo(html) {
  const rows = [];
  const seen = new Set();
  for (const m of html.matchAll(/<td align="center">(\d+)\.<\/td>\s*<td><a href="([^"]+)"[^>]*>([^<]+)<\/a><\/td>\s*<td class="ws">([^<]*)<\/td>/g)) {
    const term = decodeHtml(m[3]);
    if (seen.has(term)) continue;
    seen.add(term);
    rows.push({ geo: 'CN', term, rank: Number(m[1]), score: parseCount(m[4]) || null, score_label: m[4].trim() ? `${m[4].trim()} nhiệt` : '', url: decodeHtml(m[2]) });
  }
  if (!rows.length) throw new Error('tophub (Weibo): không thấy bảng (site đổi định dạng?)');
  return rows;
}

export default {
  id: 'weibo',
  label: 'Weibo (qua tophub)',
  order: 55,
  timeoutMs: 30000,
  async fetch() {
    return eachGeo('Weibo', ['CN'], async () => parseTophubWeibo(await getText('https://tophub.today/n/KqndgxeLl9')));
  },
};
