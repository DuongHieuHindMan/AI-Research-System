// X (Twitter) trending topics per country, scraped from getdaytrends.com (has tweet volume); trends24.in as fallback.
import { decodeHtml, eachGeo, getText, parseCount, sleep } from '../util.js';

const GEOS = [
  { geo: 'VN', gdt: 'vietnam', t24: 'vietnam' }, { geo: 'US', gdt: 'united-states', t24: 'united-states' },
  { geo: 'JP', gdt: 'japan', t24: 'japan' }, { geo: 'KR', gdt: 'korea', t24: 'south-korea' },
  { geo: 'ID', gdt: 'indonesia', t24: 'indonesia' }, { geo: 'BR', gdt: 'brazil', t24: 'brazil' },
  { geo: 'GB', gdt: 'united-kingdom', t24: 'united-kingdom' },
]; // Taiwan: neither site lists it (404)

const xUrl = t => `https://x.com/search?q=${encodeURIComponent(t)}`;
const row = (geo, rank, term, volume) => ({ geo, term, rank, score: volume || null, score_label: volume ? `${volume.toLocaleString('en-US')} tweet` : '', url: xUrl(term) });

export function parseGetDayTrends(html, geo) {
  // top 15 sit in the first table, ranks 16-50 in the collapsed #moreTrends table
  const table = [...html.matchAll(/<table[^>]*class="[^"]*ranking trends[^"]*"[\s\S]*?<\/table>/g)].map(m => m[0]).join('');
  if (!table) throw new Error('getdaytrends: không thấy bảng xu hướng (site đổi định dạng?)');
  const out = [];
  for (const m of table.matchAll(/<th scope="row" class="pos">(\d+)<\/th><td class="main"><a [^>]*>([^<]+)<\/a>(?:<div class="desc"><span class="small text-muted">([^<]*)<\/span>)?/g)) {
    out.push(row(geo, Number(m[1]), decodeHtml(m[2]), parseCount(m[3])));
  }
  if (!out.length) throw new Error('getdaytrends: bảng rỗng');
  return out;
}

export function parseTrends24(html, geo) {
  const list = html.match(/<ol class="?trend-card__list"?>([\s\S]*?)<\/ol>/)?.[1];
  if (!list) throw new Error('trends24: không thấy danh sách (site đổi định dạng?)');
  const out = [];
  for (const m of list.matchAll(/<a [^>]*class="?trend-link"?[^>]*>([^<]+)<\/a>\s*<span[^>]*data-count="?(\d*)/g)) {
    out.push(row(geo, out.length + 1, decodeHtml(m[1]), Number(m[2]) || 0));
  }
  if (!out.length) throw new Error('trends24: danh sách rỗng');
  return out;
}

export default {
  id: 'x-trends',
  label: 'X (Twitter)',
  order: 20,
  timeoutMs: 120000,
  async fetch() {
    return eachGeo('X', GEOS, async g => {
      try {
        return parseGetDayTrends(await getText(`https://getdaytrends.com/${g.gdt}/`), g.geo);
      } catch (err) {
        await sleep(300);
        return parseTrends24(await getText(`https://trends24.in/${g.t24}/`), g.geo);
      }
    }, 400);
  },
};
