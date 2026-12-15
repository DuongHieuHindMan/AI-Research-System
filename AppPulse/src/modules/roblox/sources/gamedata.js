// gamedata.live via the shared reader (src/lib/gamedata.js). Three kinds of page:
//   /roblox           the board, top 100 by players: players now, 24h peak, 7-day change
//   /roblox-earnings  top 100 by estimated earnings: developer earnings + player spending per month (RANGES), hours per day
//   /game/<slug>      only for what the lists lack (visits, favourites, players per device) and for the game's Roblox id,
//                     capped at GAME_PAGES per sync, one at a time with a pause
// List rows carry a slug, not a Roblox id: a slug is resolved on its game page once and remembered.
import { getPage, parseBoard, parseChange, parseGamePage, parseNum, parseRange } from '../../../lib/gamedata.js';
import { cachedIds, cacheId, collector, normTitle, sleep, universeIds } from '../lib.js';

const GAME_PAGES = 15;
const PAUSE_MS = 1000;
const ref = slug => `gamedata:${slug}`;

const EXACT = { '24-hour peak': 'ccu_peak_24h', 'Peak since tracking': 'all_time_peak_ccu', 'Total visits': 'visits', 'Visits yesterday': 'visits_day', Favourites: 'favorites' };
const ESTIMATE = { '30-day average': 'ccu_avg_30d', 'Hours played per day': 'hours_day' };
const BAND = { 'Developer earnings per month': 'dev_revenue_month_usd', 'Player spending per month': 'player_spend_month_usd', Mobile: 'ccu_mobile', PC: 'ccu_pc', Console: 'ccu_console' };

/** Board row -> [[metric, value, kind]] */
export const boardMetrics = row => [
  ['ccu', parseNum(row.cols['Players now']), 'exact'],
  ['ccu_peak_24h', parseNum(row.cols['24h peak']), 'exact'],
  ['ccu_change_7d_pct', parseChange(row.cols['7-day change']), 'exact'],
];

/** Earnings row -> [[metric, value | [min, max], kind]] */
export const earningsMetrics = row => [
  ['dev_revenue_month_usd', parseRange(row.cols['Developer earnings / month']), 'band'],
  ['player_spend_month_usd', parseRange(row.cols['Player spending / month']), 'band'],
  ['hours_day', parseNum(row.cols['Hours played / day']), 'estimate'],
  ['ccu_avg_30d', /avg players/.test(row.note) ? parseNum(row.note) : null, 'estimate'],
];

/** Parsed game page -> { placeId, developer, metrics }; throws when it is not a Roblox game or the known boxes are gone. */
export function pageMetrics(page) {
  const placeId = page.url?.match(/^https:\/\/www\.roblox\.com\/games\/(\d+)/)?.[1];
  if (!placeId || !page.boxes['24-hour peak']) throw new Error('gamedata.live: trang game đổi cấu trúc (thiếu link Roblox hoặc ô "24-hour peak")');
  const box = label => page.boxes[label] ?? {};
  return {
    placeId, developer: page.developer,
    metrics: [
      ['ccu', page.players, 'exact'],
      ...Object.entries(EXACT).map(([label, metric]) => [metric, parseNum(box(label).full ?? box(label).v), 'exact']),
      ...Object.entries(ESTIMATE).map(([label, metric]) => [metric, parseNum(box(label).v), 'estimate']),
      ...Object.entries(BAND).map(([label, metric]) => [metric, parseRange(box(label).v), 'band']),
    ],
  };
}

const pages2 = async path => [...parseBoard(await getPage(path)), ...parseBoard(await getPage(`${path}?page=2`).catch(() => ''))];

export default {
  id: 'gamedata', label: 'gamedata.live', order: 60, timeoutMs: 90000,
  async fetch({ db }) {
    const board = (await pages2('/roblox')).filter(r => r.src === 'roblox');
    if (!board.length || boardMetrics(board[0])[0][1] == null) throw new Error('gamedata.live: không đọc được bảng /roblox (cấu trúc trang đổi?)');
    const earnings = await pages2('/roblox-earnings').catch(() => []);
    if (earnings.length && !earningsMetrics(earnings[0])[0][1]) throw new Error('gamedata.live: không đọc được khoảng doanh thu ở /roblox-earnings (cấu trúc trang đổi?)');
    const rows = new Map([...earnings, ...board].map(r => [r.slug, r])); // slug -> a row (for title/icon)

    // Game pages: slugs with no known id first (earnings order, then board order), then the top of the board.
    const ids = cachedIds(db);
    const unknown = [...rows.keys()].filter(slug => !ids.has(ref(slug)));
    const visit = [...new Set([...unknown, ...board.map(r => r.slug)])].slice(0, GAME_PAGES);
    const pages = new Map();
    let lastError;
    for (const slug of visit) {
      await sleep(PAUSE_MS);
      try { pages.set(slug, pageMetrics(parseGamePage(await getPage(`/game/${slug}`)))); } catch (err) { lastError = err; }
    }
    if (visit.length && !pages.size) throw lastError;
    const uni = await universeIds(db, [...pages.values()].map(p => p.placeId));
    for (const [slug, p] of pages) if (uni.has(p.placeId)) { ids.set(ref(slug), uni.get(p.placeId)); cacheId(db, ref(slug), uni.get(p.placeId)); }

    // shortcut: a slug whose page was not read yet is matched by title to games already stored, only when exactly one
    // stored game has that title, and never remembered; drop this once every listed slug has been resolved by its page.
    const byTitle = new Map();
    for (const g of db.prepare("SELECT id, title FROM games WHERE platform = 'roblox'").all()) byTitle.set(normTitle(g.title), byTitle.has(normTitle(g.title)) ? null : g.id);
    const idOf = row => ids.get(ref(row.slug)) ?? byTitle.get(normTitle(row.title));

    const c = collector();
    const put = (row, metrics, more) => {
      const id = idOf(row);
      if (!id) return;
      c.item({ id, title: row.title, icon: row.icon, extra: { links: { gamedata: `https://gamedata.live/game/${row.slug}` } }, ...more });
      for (const [metric, value, kind] of metrics) kind === 'band' ? c.band(id, metric, value) : c.add(id, metric, value, kind);
    };
    for (const [slug, p] of pages) put(rows.get(slug), p.metrics, { developer: p.developer, url: `https://www.roblox.com/games/${p.placeId}` });
    for (const row of earnings) put(row, earningsMetrics(row));
    for (const row of board) put(row, boardMetrics(row));
    return c.done();
  },
};