// Nintendo eShop US via the Algolia index nintendo.com's own store pages query (app id + search-only key are public:
// they ship in that frontend and in the npm package nintendo-switch-eshop). One request: the games Nintendo ranks most
// popular, with US price, release date, publisher. popularityRank / trendingRank are Nintendo's own ordering (kind 'rank').
import { collector } from '../../../lib/collector.js';
import { getText, titleKey } from '../util.js';

const URL = 'https://U3B6GR4UA3-dsn.algolia.net/1/indexes/store_game_en_us/query';
const HEADERS = { 'content-type': 'application/json', 'x-algolia-application-id': 'U3B6GR4UA3', 'x-algolia-api-key': 'a29c6927638bfd8cee23993e51e721c9' };
const TOP = 100;
const FIELDS = ['title', 'urlKey', 'releaseDate', 'price', 'softwarePublisher', 'softwareDeveloper', 'gameGenreLabels', 'productImageSquare', 'popularityRank', 'trendingRank', 'platform'];

/** Algolia answer -> { items, metrics }; a title on both Switch and Switch 2 keeps its better rank. Throws when the shape changed. */
export function parse(json) {
  const hits = json?.hits;
  if (!Array.isArray(hits) || !hits.length || !hits[0].title || !(hits[0].popularityRank > 0)) throw new Error('Nintendo eShop US: câu trả lời Algolia đổi cấu trúc (thiếu hits/title/popularityRank)');
  const c = collector(), seen = new Set();
  for (const h of hits.toSorted((a, b) => a.popularityRank - b.popularityRank)) {
    const id = titleKey(h.title);
    if (!id || !h.urlKey || seen.has(id)) continue;
    seen.add(id);
    const url = `https://www.nintendo.com/us/store/products/${h.urlKey}/`;
    c.item({
      id, title: h.title, developer: h.softwareDeveloper || h.softwarePublisher, genre: h.gameGenreLabels?.[0], released: h.releaseDate?.slice(0, 10), icon: h.productImageSquare,
      extra: { links: { 'nintendo-us': url }, platforms: { switch: true } },
    });
    c.add(id, 'rank_eshop_us', h.popularityRank, 'rank');
    if (h.trendingRank > 0) c.add(id, 'rank_eshop_us_trending', h.trendingRank, 'rank');
    c.add(id, 'price_eshop_us', h.price?.finalPrice, 'exact');
  }
  return c.done();
}

export default {
  id: 'nintendo-us', label: 'Nintendo eShop US', order: 60, shared: true,
  async fetch() {
    const body = JSON.stringify({ query: '', hitsPerPage: TOP, filters: `popularityRank > 0 AND popularityRank <= ${TOP}`, attributesToRetrieve: FIELDS, attributesToHighlight: [] });
    return parse(JSON.parse(await getText(URL, { method: 'POST', headers: HEADERS, body })));
  },
};
