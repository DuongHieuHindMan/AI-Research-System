// Steam store charts, from the JSON the store's own search page loads (store.steampowered.com/search/results/?infinite=1;
// robots.txt disallows only /share/, /email/, /widget/ and account paths). 100 rows per request (count above 100 is ignored),
// paged with `start` until `total_count`:
//   filter=topsellers   Top Sellers (by revenue, games only: category1=998)   ~6.5k rows, ~66 requests
//   filter=popularnew   New & Trending                                        ~400 rows, ~4 requests
// Rows carry the appid, price in cents (cc=us), discount, release date and the capsule image. (The review text in a row counts
// reviews in English only, so it is not taken: reviews come from steam-details / SteamSpy, all languages.) Any page that fails or comes back
// empty before `total_count` rejects: a truncated chart must never replace a good one.
import { decode, getJson, knob, parseStoreDate, sleep } from '../util.js';

const MAX_PAGES = knob('APPPULSE_STEAM_STORE_MAX_PAGES'); // per chart; unset = until the chart ends
// The store answers HTTP 429 to a faster crawl (66 requests at 0.3 s got it on the 2026-12-16 smoke): 1.5 s apart, 30 s+ back-off.
const PAUSE_MS = knob('APPPULSE_STEAM_STORE_PAUSE_MS', 1500);
const PAGE = 100;
const CHARTS = [['topsellers', 'sellers', 'rank_top_sellers', 'Top Sellers (Steam Store)'], ['popularnew', 'trending', 'rank_new_trending', 'New & Trending (Steam Store)']];

/** results_html of one page -> [{ id, title, price, base_price, discount_pct, released, review... }] in page order. */
export function parseRows(html) {
  const rows = [];
  for (const chunk of String(html).split('<a href="').slice(1)) {
    const id = chunk.match(/data-ds-appid="(\d+)"/)?.[1]; // bundles and packages have no appid: not games
    if (!id) continue;
    const title = decode(chunk.match(/<span class="title">([\s\S]*?)<\/span>/)?.[1] ?? '').trim();
    if (!title) throw new Error(`Steam Store: dòng ${id} không có tên (cấu trúc đổi?)`);
    const cents = chunk.match(/data-price-final="(\d+)"/)?.[1], disc = Number(chunk.match(/data-discount="(\d+)"/)?.[1] ?? 0);
    const orig = chunk.match(/discount_original_price">\$([\d,.]+)</)?.[1];
    rows.push({
      id, title, price: cents == null ? null : Number(cents) / 100, discount_pct: disc,
      base_price: orig ? Number(orig.replace(/,/g, '')) : (cents == null ? null : Number(cents) / 100),
      released: parseStoreDate(decode(chunk.match(/search_released[^>]*>\s*([^<]*?)\s*</)?.[1] ?? '')),
      // the capsule URL of newer apps carries a hash the appid alone cannot rebuild
      capsule: chunk.match(/<div class="search_capsule"><img src="([^"?]+)/)?.[1] ?? null,
    });
  }
  return rows;
}

/** { chart rows by list } -> { items, metrics, lists }. `pages` = { list: [rows...] } with each list in rank order. */
export function build(pages) {
  const items = new Map(), metrics = [], lists = {};
  for (const [, list, metric, chart] of CHARTS) {
    const seen = new Set(), ids = [];
    for (const r of pages[list] ?? []) {
      if (seen.has(r.id)) continue; // a chart shifting while it is read repeats a row: keep the first position
      seen.add(r.id); ids.push(r.id);
      const rank = ids.length, prev = items.get(r.id);
      items.set(r.id, {
        ...prev, ...r,
        ranks: [...(prev?.ranks ?? []), { country: 'us', chart, rank, delta: null }], links: { 'steam-store': `https://store.steampowered.com/app/${r.id}` },
      });
      metrics.push({ game_id: r.id, metric, value: rank, kind: 'rank' });
    }
    lists[list] = ids;
  }
  const seen = new Set();
  for (const it of items.values()) {
    for (const [metric, value] of [['price', it.price], ['price_base', it.base_price], ['discount_pct', it.discount_pct]]) {
      if (value != null && !seen.has(`${it.id}|${metric}`)) { seen.add(`${it.id}|${metric}`); metrics.push({ game_id: it.id, metric, value, kind: 'exact' }); }
    }
  }
  return { items: [...items.values()], metrics, lists };
}

async function fetchChart(filter) {
  const rows = [];
  for (let start = 0, total = Infinity, page = 0; start < total && page < MAX_PAGES; start += PAGE, page++) {
    if (page) await sleep(PAUSE_MS);
    const url = `https://store.steampowered.com/search/results/?query&start=${start}&count=${PAGE}&filter=${filter}&infinite=1&cc=us&l=english&category1=998`;
    const json = await getJson(url, { tries: 4, retryWait: 30000 });
    if (typeof json?.results_html !== 'string' || !Number.isFinite(json.total_count)) throw new Error(`Steam Store ${filter}: thiếu results_html/total_count (cấu trúc đổi?)`);
    total = json.total_count;
    const got = parseRows(json.results_html);
    if (!got.length && start < total) throw new Error(`Steam Store ${filter}: trang start=${start} rỗng (tổng ${total})`);
    rows.push(...got);
  }
  return rows;
}

export default {
  id: 'steam-store', label: 'Steam Store (Top Sellers · New & Trending)', order: 40, timeoutMs: 900000, sparse: ['price', 'price_base', 'discount_pct'],
  async fetch() {
    const pages = {};
    for (const [filter, list] of CHARTS) pages[list] = await fetchChart(filter);
    return build(pages);
  },
};
