// Gamalytic (gamalytic.com): estimated copies sold per Steam game, from its public list API, which needs no key:
//   https://api.gamalytic.com/steam-games/list?limit=1000&page=N&fields=...   ~143k games, 144 pages, newest estimate first by copies
// (robots.txt allows everything). /game/<id> and the revenue / wishlist fields need a paid key; the list answers `{}` for them, and
// this module never calculates a revenue of its own. APPPULSE_GAMALYTIC_MAX_PAGES caps the pages (default: all). Nothing is replaced
// or deleted (rows are merged by appid), so a page that still fails after 3 tries ends the crawl and keeps the pages read (the
// games come best-selling first), noted in the sync report; a first page that fails fails the source.
import { getJson, knob, sleep } from '../util.js';

const MAX_PAGES = knob('APPPULSE_GAMALYTIC_MAX_PAGES');
const PAUSE_MS = knob('APPPULSE_GAMALYTIC_PAUSE_MS', 250);
const FIELDS = 'steamId,name,copiesSold,price,reviewScore,releaseDate,developers,publishers,genres';

/** One list answer -> { items, metrics, pages }. Throws when the shape is not the one this reader knows. */
export function parse(json) {
  if (!Array.isArray(json?.result) || !Number.isFinite(json.pages)) throw new Error('Gamalytic: thiếu result/pages (cấu trúc đổi?)');
  const items = [], metrics = [];
  for (const g of json.result) {
    if (g.steamId == null || !g.name) continue;
    const id = String(g.steamId), copies = Number(g.copiesSold) || 0;
    items.push({
      id, title: g.name, developer: g.developers?.[0] ?? null, publisher: g.publishers?.[0] ?? null, genre: g.genres?.join(', ') || null,
      price: g.price == null ? null : Number(g.price), released: g.releaseDate > 0 ? new Date(g.releaseDate).toISOString().slice(0, 10) : null,
      copies_est: copies || null, links: { gamalytic: `https://gamalytic.com/game/${id}` },
    });
    if (copies) metrics.push({ game_id: id, metric: 'copies_sold', value: copies, kind: 'estimate' });
  }
  return { items, metrics, pages: json.pages };
}

export default {
  id: 'gamalytic', label: 'Gamalytic', order: 60, bulk: true, timeoutMs: 900000, sparse: ['copies_sold'],
  async fetch() {
    const items = new Map(), metrics = [];
    let note;
    for (let page = 0, pages = Infinity; page < pages && page < MAX_PAGES; page++) {
      if (page) await sleep(PAUSE_MS);
      let out;
      try {
        out = parse(await getJson(`https://api.gamalytic.com/steam-games/list?limit=1000&page=${page}&fields=${FIELDS}`, { ms: 60000 }));
        if (!out.items.length) throw new Error(`trang ${page} rỗng (tổng ${out.pages} trang)`);
      } catch (err) {
        if (!page) throw err;
        note = `dừng ở trang ${page}/${pages}: ${err.message}`;
        break;
      }
      pages = out.pages;
      for (const it of out.items) items.set(it.id, it);
      metrics.push(...out.metrics);
    }
    const seen = new Set(); // a list that shifts while it is read repeats a game
    return { items: [...items.values()], metrics: metrics.filter(m => !seen.has(m.game_id) && seen.add(m.game_id)), note };
  },
};
