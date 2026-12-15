// Nintendo Europe eShop Switch games (Solr, searching.nintendo-europe.com): every document of two lists, paged with start/rows.
// A page that fails fails the whole source (save() then keeps the previous rows) instead of storing a truncated catalog.
import { fetchAllPages, getJson, toIsoDay } from '../util.js';

const PAGE_SIZE = 1000; // rows per request (about 4 MB; 5000 works but takes 10 s)
const CONCURRENCY = 2; // pages in flight at once
const PAUSE_MS = 0; // wait after each page of a worker; raise if the search starts answering 429
const BASE = 'type:GAME AND system_type:nintendoswitch*';
// One row per game, so the first chart that lists a game keeps it: Deals first (a subset of the catalog), or it would end up empty.
// `fs_id` breaks ties in the sort: without it Solr may repeat or skip documents between pages.
const LISTS = [
  { chart: 'Nintendo Switch Deals', fq: `${BASE} AND price_has_discount_b:true AND price_sorting_f:[0.01 TO 100]`, sort: 'price_discount_percentage_f desc, fs_id asc' }, // 3492 on 2026-12-15
  { chart: 'Nintendo Switch New & Popular', fq: `${BASE} AND price_sorting_f:[0 TO 100]`, sort: 'date_from desc, fs_id asc' }, // 20550 on 2026-12-15, newest first
];

const pageUrl = (list, start) => `https://searching.nintendo-europe.com/en/select?q=*&fq=${encodeURIComponent(list.fq)}&sort=${encodeURIComponent(list.sort)}&start=${start}&rows=${PAGE_SIZE}&wt=json`;

/** One Solr document -> console_games row, or null without id/title. */
export function toGame(d, rank, chart) {
  const id = String(d.fs_id || d.nsuid_txt?.[0] || '');
  if (!id || !d.title) return null;
  const price = typeof d.price_lowest_f === 'number' && d.price_lowest_f >= 0 ? d.price_lowest_f : (typeof d.price_sorting_f === 'number' && d.price_sorting_f >= 0 ? d.price_sorting_f : 0);
  const basePrice = typeof d.price_regular_f === 'number' && d.price_regular_f >= 0 ? d.price_regular_f : price;
  const discount = Number(d.price_discount_percentage_f || 0);
  const genres = Array.isArray(d.pretty_game_categories_txt) ? d.pretty_game_categories_txt
    : Array.isArray(d.game_categories_txt) ? d.game_categories_txt.map(s => s.charAt(0).toUpperCase() + s.slice(1))
      : ['Switch'];
  const cover = d.image_url_sq_s || d.image_url || '';
  const hero = d.image_url_h2x1_s || cover;
  return {
    platform: 'nintendo',
    id,
    title: d.title,
    publisher: d.publisher || 'Nintendo',
    genre: genres[0] || 'Switch',
    sub_platforms: ['Nintendo Switch'],
    cover,
    hero,
    released: toIsoDay(d.date_from || d.dates_released_dts?.[0]),
    price: Math.round(price * 100) / 100,
    base_price: Math.round(basePrice * 100) / 100,
    discount_pct: Math.round(discount),
    currency: 'GBP',
    score: null,
    ratings: null,
    rank,
    chart,
    store_url: d.url ? `https://www.nintendo.com${d.url}` : 'https://www.nintendo.com/en-gb/',
    tags: [...genres.slice(0, 3), discount > 0 ? `-${Math.round(discount)}%` : null, price === 0 ? 'Free' : null].filter(Boolean),
    screenshots: [hero, cover].filter(Boolean),
    description: String(d.excerpt || d.product_catalog_description_s || '').trim(),
  };
}

async function fetchNintendoSwitchGames() {
  const out = [];
  const seen = new Set();
  for (const list of LISTS) {
    const pairs = await fetchAllPages(async start => {
      const r = (await getJson(pageUrl(list, start), {}, { ms: 60000 }))?.response;
      if (!Array.isArray(r?.docs) || typeof r.numFound !== 'number') throw new Error(`${list.chart}: câu trả lời đổi cấu trúc (thiếu response.docs/numFound)`);
      return { total: r.numFound, rows: r.docs };
    }, PAGE_SIZE, CONCURRENCY, PAUSE_MS);
    for (const [d, rank] of pairs) {
      const g = toGame(d, rank, list.chart);
      if (!g || seen.has(g.id)) continue;
      seen.add(g.id);
      out.push(g);
    }
  }
  return out;
}

export default {
  id: 'nintendo',
  label: 'Nintendo Switch eShop',
  order: 30,
  timeoutMs: 600000, // 25 pages of ~4 MB at 2 in flight: about 40 s measured; room for retries
  fetch: () => fetchNintendoSwitchGames(),
};
