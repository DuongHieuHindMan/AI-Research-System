// gamedata.live estimates of players on each console, via the shared reader (src/lib/gamedata.js):
//   /playstation, /xbox, /switch   every page (?page=N, 50 rows each, ~2000 games per board): an estimated RANGE of players right now, rank, 7-day change
//   /game/<slug>                    only the top GAME_PAGES games, one at a time with a pause: Twitch viewers,
//                                   the all-platform range, copies sold, developer, release date
// No console maker publishes player counts. gamedata.live builds each range from Twitch viewers on the top 100 streams
// x 15–60 players per viewer (row badge "Estimate"), from live Steam players / Steam's assumed 10–30% share of all
// players ("Steam"), or from Fortnite's own count ("Fortnite"). Reference only: stored as kind 'band' / 'estimate'.
// robots.txt disallows /api/ and /search; neither is requested.
import { SITE, getPage, parseChange, parseGamePage, parseNum, parseRange, readBoard } from '../../../lib/gamedata.js';
import { collector } from '../../../lib/collector.js';
import { sleep, titleKey } from '../util.js';

const BOARDS = { ps: ['/playstation', 'PlayStation'], xbox: ['/xbox', 'Xbox'], switch: ['/switch', 'Switch'] };
const GAME_PAGES = 15;
const PAUSE_MS = 1000;

/** Board row -> { basis, metrics: [[metric, value | [min, max], kind]] }; `basis` is the badge: what the estimate is built on. */
export function boardMetrics(row, sub) {
  const [range, ...under] = (row.cols[`On ${BOARDS[sub][1]} now (est.)`] ?? '').split(' ');
  const note = under.join(' '); // '41,532 on Steam' | '219,776 on all devices' | ''
  return {
    basis: row.note.match(/^(Estimate|Steam|Fortnite)/)?.[1] ?? null,
    metrics: [
      [`players_now_${sub}`, parseRange(range), 'band'],
      [`rank_gamedata_${sub}`, row.rank, 'rank'],
      ['change_7d_pct', parseChange(row.cols['7-day change']), 'estimate'],
      ['steam_ccu', /on Steam/.test(note) ? parseNum(note) : null, 'exact'],
      ['players_all_devices', /on all devices/.test(note) ? parseNum(note) : null, 'exact'],
    ],
  };
}

/** Parsed game page -> { platforms, metrics } for what the boards lack. */
export function pageMetrics(page) {
  const box = label => page.boxes[label]?.v;
  const subs = Object.entries(BOARDS).filter(([, [, name]]) => page.platforms.includes(name)).map(([sub]) => sub);
  return {
    platforms: Object.fromEntries(subs.map(sub => [sub, true])),
    metrics: [
      ['twitch_viewers', page.twitch, 'exact'],
      ['players_now_all', parseRange(box('All platforms')), 'band'],
      ...subs.map(sub => [`players_now_${sub}`, parseRange(box(BOARDS[sub][1])), 'band']),
      // A Steam game's page counts Steam copies only (a range); a console-only page quotes one analyst figure.
      page.url ? ['copies_sold_steam', parseRange(box('Copies sold')), 'band'] : ['copies_sold', parseNum(box('Copies sold')), 'estimate'],
    ],
  };
}

export default {
  id: 'gamedata', label: 'gamedata.live', order: 40, timeoutMs: 600000, shared: true,
  async fetch() {
    const boards = {};
    let lastError;
    for (const [sub, [path]] of Object.entries(BOARDS)) {
      boards[sub] = await readBoard(path).catch(err => { lastError = err; return []; }); // one board down keeps the others
      if (boards[sub].length && !boardMetrics(boards[sub][0], sub).metrics[0][1]) throw new Error(`gamedata.live: không đọc được khoảng người chơi ở ${path} (cấu trúc trang đổi?)`);
    }
    if (!Object.values(boards).some(rows => rows.length)) throw lastError ?? new Error('gamedata.live: không đọc được bảng console nào (cấu trúc trang đổi?)');

    const c = collector(), done = new Set(), slugs = new Map(); // slug -> item id
    const put = (id, [metric, value, kind]) => {
      if (done.has(`${id}|${metric}`)) return; // a game on three boards repeats its game-level figures
      done.add(`${id}|${metric}`);
      kind === 'band' ? c.band(id, metric, value) : c.add(id, metric, value, kind);
    };
    const extras = new Map(); // id -> the item's extra; platforms is an object because json_patch replaces arrays when sources merge
    for (const [sub, rows] of Object.entries(boards)) {
      for (const row of rows) {
        const id = titleKey(row.title);
        if (!id) continue;
        const { basis, metrics } = boardMetrics(row, sub);
        if (!extras.has(id)) extras.set(id, { links: { gamedata: `${SITE}/game/${row.slug}` }, basis: { gamedata: basis }, platforms: {} });
        extras.get(id).platforms[sub] = true;
        slugs.set(row.slug, id);
        c.item({ id, title: row.title, icon: row.icon, extra: extras.get(id) });
        for (const m of metrics) put(id, m);
      }
    }

    // Game pages, best-ranked first across the three boards.
    const visit = [...new Set(Array.from({ length: 50 }, (_, i) => Object.values(boards).map(rows => rows[i]?.slug)).flat().filter(s => slugs.has(s)))].slice(0, GAME_PAGES);
    let read = 0;
    for (const slug of visit) {
      await sleep(PAUSE_MS);
      try {
        const page = parseGamePage(await getPage(`/game/${slug}`));
        const id = slugs.get(slug), p = pageMetrics(page);
        Object.assign(extras.get(id).platforms, p.platforms);
        c.item({ id, developer: page.developer, released: page.released });
        for (const m of p.metrics) put(id, m);
        read++;
      } catch (err) { lastError = err; } // a page that fails only loses its extras: the board figures stand
    }
    if (visit.length && !read) throw lastError;
    return c.done();
  },
};
