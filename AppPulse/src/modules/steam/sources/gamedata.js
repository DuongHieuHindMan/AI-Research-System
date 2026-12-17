// gamedata.live /sales: Steam copies sold and gross revenue as ESTIMATED RANGES, 50 games per page (?page=N), best sellers first,
// ~100 pages (~5000 games) then an empty page. Read with the shared reader (src/lib/gamedata.js); robots.txt disallows only /api/
// and /search. The ranges come from review counts x price (gamedata.live says "from official review counts and prices"); free games
// show "Free to play" and get no revenue. The row has no appid: it is read from the capsule URL (steam/apps/<appid>/...); a row
// without one is skipped. APPPULSE_GAMEDATA_STEAM_MAX_PAGES caps the pages (default: until the empty page). A page is tried 3 times
// (the site answered HTTP 500 once at page 172 of ~170); rows are merged by appid, so a page that still fails ends the crawl and keeps
// the pages read, noted in the sync report; a failing first page fails the source.
import { SITE, getPage, parseBoard, parseNum, parseRange } from '../../../lib/gamedata.js';
import { knob, sleep } from '../util.js';

const MAX_PAGES = knob('APPPULSE_GAMEDATA_STEAM_MAX_PAGES', 400);
const PAUSE_MS = knob('APPPULSE_GAMEDATA_STEAM_PAUSE_MS', 700);
async function retry(fn, tries = 3) {
  for (let n = 1; ; n++) {
    try { return await fn(); } catch (err) { if (n >= tries) throw err; await sleep(2000 * n); }
  }
}
const mid = r => Math.round((r[0] + r[1]) / 2);

/** One /sales board -> { items, metrics, skipped }. Throws when a board has rows but not the columns this reader knows. */
export function parse(rows) {
  const items = [], metrics = [];
  let skipped = 0;
  if (rows.length && !('Copies sold' in rows[0].cols && 'Gross revenue' in rows[0].cols)) throw new Error('gamedata.live /sales: thiếu cột Copies sold / Gross revenue (cấu trúc đổi?)');
  for (const r of rows) {
    const id = r.icon?.match(/\/steam\/apps\/(\d+)\//)?.[1];
    if (!id) { skipped++; continue; }
    const copies = parseRange(r.cols['Copies sold']), revenue = parseRange(r.cols['Gross revenue']);
    const add = (metric, value, kind) => { if (value != null) metrics.push({ game_id: id, metric, value, kind }); };
    items.push({
      id, title: r.title, copies_est: copies ? mid(copies) : null, revenue_sales_est: revenue ? mid(revenue) : null,
      links: { gamedata: `${SITE}/game/${r.slug}` },
    });
    if (copies) { add('copies_sold_min', copies[0], 'band'); add('copies_sold_max', copies[1], 'band'); }
    if (revenue) { add('revenue_min', revenue[0], 'band'); add('revenue_max', revenue[1], 'band'); }
    add('reviews_total', parseNum(r.cols.Reviews), 'exact');
  }
  return { items, metrics, skipped };
}

export default {
  id: 'gamedata', label: 'gamedata.live (Steam sales)', order: 70, timeoutMs: 600000, sparse: ['copies_sold_min', 'copies_sold_max', 'revenue_min', 'revenue_max', 'reviews_total'],
  async fetch() {
    const items = new Map(), metrics = [];
    let note;
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1) await sleep(PAUSE_MS);
      let rows;
      try { rows = parseBoard(await retry(() => getPage(`/sales?page=${page}`))); } catch (err) {
        if (page === 1) throw err;
        note = `dừng ở trang ${page}: ${err.message}`;
        break;
      }
      if (!rows.length) {
        if (page === 1) throw new Error('gamedata.live /sales: không đọc được bảng nào (cấu trúc đổi?)');
        break;
      }
      const out = parse(rows);
      for (const it of out.items) items.set(it.id, it);
      metrics.push(...out.metrics);
    }
    const seen = new Set();
    return { items: [...items.values()], metrics: metrics.filter(m => !seen.has(`${m.game_id}|${m.metric}`) && seen.add(`${m.game_id}|${m.metric}`)), note };
  },
};
