// PlayStation Store US: every product of two store categories, paged through categoryGridRetrieve. A page that fails
// fails the whole source (save() then keeps the previous rows) instead of storing a truncated catalog.
import { fetchAllPages, getJson, parseDiscountPct, parsePriceUsd } from '../util.js';
import { fillDates } from '../ps-dates.js';

const PAGE_SIZE = 100; // the largest `size` the API accepts (probed 2026-12-15)
const CONCURRENCY = 3; // pages in flight at once (no 429 seen at 3)
const PAUSE_MS = 0; // wait after each page of a worker; raise if the store starts answering 429
// One row per game, so the first chart that lists a product keeps it: Free-to-Play first, or Best Sellers would swallow all of it.
const CATEGORIES = [
  // 474 products on 2026-12-15, the store's own "Most Downloaded" order. (The old id d71e8e6d... answered with the all-games list.)
  { id: '30749d2c-738f-4c36-9d6b-7ed517cca9ee', chart: 'PS Store Free-to-Play', sortBy: null },
  // 9889 products (games, editions, add-ons) on 2026-12-15; the category's default order is release date, sales30 = best sellers.
  { id: '4cbf39e2-5749-4970-ba81-93a489e4570c', chart: 'PS Store Best Sellers', sortBy: { name: 'sales30', isAscending: false } },
];
const HASH = '9845afc0dbaab4965f6563fffc703f588c8e76792000e8610843b8d3ee9c4c09';
const HEADERS = { 'x-psn-store-locale-override': 'en-US', 'content-type': 'application/json' };

export const pageUrl = (cat, offset) => 'https://web.np.playstation.com/api/graphql/v1/op?operationName=categoryGridRetrieve'
  + `&variables=${encodeURIComponent(JSON.stringify({ id: cat.id, pageArgs: { size: PAGE_SIZE, offset }, sortBy: cat.sortBy, filterBy: [], facetOptions: [] }))}`
  + `&extensions=${encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: HASH } }))}`;

/** One API product -> console_games row (rank = position in the chart). */
export function toGame(p, rank, chart) {
  const media = p.media ?? [];
  const cover = media.find(m => m.role === 'GAMEHUB_COVER_ART' || m.role === 'EDITION_KEY_ART' || m.role === 'MASTER')?.url || media[0]?.url || '';
  const hero = media.find(m => m.role === 'FOUR_BY_THREE_BANNER' || m.role === 'BACKGROUND')?.url || cover;
  const basePrice = parsePriceUsd(p.price?.basePrice);
  const salePrice = p.price?.isFree ? 0 : parsePriceUsd(p.price?.discountedPrice || p.price?.basePrice);
  const discount = parseDiscountPct(p.price?.discountText);
  const platforms = Array.isArray(p.platforms) && p.platforms.length ? p.platforms : ['PS5'];
  const isPreorder = (p.skus ?? []).some(s => s.type === 'PREORDER');
  return {
    platform: 'ps',
    id: p.id,
    title: p.name,
    publisher: 'PlayStation Store',
    genre: p.localizedStoreDisplayClassification || 'Full Game',
    sub_platforms: platforms,
    cover,
    hero,
    released: null,
    price: salePrice,
    base_price: basePrice,
    discount_pct: discount,
    currency: 'USD',
    score: null,
    ratings: null,
    rank,
    chart,
    store_url: `https://store.playstation.com/en-us/product/${encodeURIComponent(p.id)}`,
    tags: [...platforms, isPreorder ? 'Pre-Order' : null, p.price?.isFree ? 'Free-to-Play' : null, discount > 0 ? `-${discount}%` : null].filter(Boolean),
    screenshots: media.filter(m => m.type === 'IMAGE' && m.url).slice(0, 4).map(m => m.url),
    description: `${p.name} trên ${platforms.join(' / ')} (${p.localizedStoreDisplayClassification || 'Full Game'}). Nguồn: PlayStation Store US (${chart}).`,
  };
}

async function fetchPlayStationGames() {
  const out = [];
  const seen = new Set();
  for (const cat of CATEGORIES) {
    const pairs = await fetchAllPages(async offset => {
      const g = (await getJson(pageUrl(cat, offset), { headers: HEADERS }))?.data?.categoryGridRetrieve;
      if (!g?.pageInfo || !Array.isArray(g.products)) throw new Error(`${cat.chart}: câu trả lời đổi cấu trúc (thiếu pageInfo/products)`);
      return { total: g.pageInfo.totalCount, rows: g.products };
    }, PAGE_SIZE, CONCURRENCY, PAUSE_MS);
    let fresh = 0;
    for (const [p, rank] of pairs) {
      if (!p?.id || !p?.name || seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(toGame(p, rank, cat.chart));
      fresh++;
    }
    // A stale category id makes the store answer with another list: every product is a duplicate and the chart would be silently empty.
    if (!fresh) throw new Error(`${cat.chart}: không có game mới (category id ${cat.id} cũ?)`);
  }
  return out;
}

export default {
  id: 'ps',
  label: 'PlayStation (PS5/PS4)',
  order: 10,
  timeoutMs: 600000 + 300000, // ~105 list requests at 3 in flight (about 40 s) + up to APPPULSE_PS_DATES_BUDGET_S (300) of product pages
  async fetch({ db }) {
    const items = await fetchPlayStationGames();
    return { items, ...await fillDates(db, items) }; // state + note go to save() through the runner's raw result
  },
};
