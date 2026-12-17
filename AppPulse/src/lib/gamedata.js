// gamedata.live reader shared by any platform module (HTML only: the site has no public API, and its robots.txt
// disallows /api/ and /search, which nothing here requests). Knows the site's page layouts, not what a platform does
// with the numbers: callers map column headers / box labels to their own metrics.
export const SITE = 'https://gamedata.live';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

/** HTML of a site path such as '/game/<slug>'. */
export async function getPage(path, ms = 15000) {
  const r = await fetch(SITE + path, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} gamedata.live${path}`);
  return r.text();
}

const PAUSE_MS = Number(process.env.APPPULSE_GAMEDATA_PAUSE_MS) || 700; // between board pages, to stay polite
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Every page of a board (`path?page=N`, 50 rows each) until an empty page or a page that does not go past the last rank:
 * past its end (e.g. rank 2000 on /switch) the site keeps serving the last page. A page that fails 3 times ends the crawl
 * with the pages already read (warned); a failing first page throws.
 */
export async function readBoard(path) {
  const all = [];
  for (let page = 1; ; page++) {
    if (page > 1) await sleep(PAUSE_MS);
    const url = page === 1 ? path : `${path}?page=${page}`;
    let html, err;
    for (let i = 0; i < 3 && html === undefined; i++) html = await getPage(url).catch(e => { err = e; return undefined; });
    if (html === undefined) {
      if (page === 1) throw err;
      console.warn(`[gamedata] ${path}: dừng ở trang ${page} (${err.message}), giữ ${all.length} dòng đã đọc`);
      break;
    }
    const rows = parseBoard(html);
    if (!rows.length || (all.length && !(rows[0].rank > all.at(-1).rank))) break;
    all.push(...rows);
  }
  return all;
}

const UNIT = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
/** '45.8B', '$980K', '1,234', '704,002 avg players' -> number; null when the text holds no number. */
export function parseNum(s) {
  const m = String(s ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMBT]\b)?/i);
  if (!m) return null;
  return m[2] ? Math.round(Number(m[1]) * UNIT[m[2].toUpperCase()]) : Number(m[1]);
}

/** '$980K–$7.4M', '150K-200K' -> [min, max]; null unless both ends are numbers and min <= max. */
export function parseRange(s) {
  const ends = String(s ?? '').split(/[–—-]/).map(parseNum);
  return ends.length === 2 && ends[0] != null && ends[1] != null && ends[0] <= ends[1] ? ends : null;
}

/** '▲ 2177% up on last week' -> 2177, '▼ 48% down on last week' -> -48; null without a number. */
export function parseChange(s) {
  const n = parseNum(s);
  return n == null ? null : (/▼|down/.test(s) ? -n : n);
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };
/** Text of an HTML fragment: tags dropped, the common entities decoded. */
export const text = html => String(html ?? '').replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, e) => ENTITY[e]).replace(/\s+/g, ' ').trim();

/**
 * A board page (most played, earnings, ...) -> one entry per game row, in page order:
 * { rank, slug, title, icon, src, note, cols }. `src` is the row's data-src (which store the game is on, when the board
 * says), `note` the small line under the title, `cols` the row's cells as text keyed by their column header.
 * Returns [] when the page holds no such table: the caller decides whether that is an error.
 */
export function parseBoard(html) {
  const table = html.match(/<table class="board"[\s\S]*?<\/table>/)?.[0] ?? '';
  const heads = [...(table.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? '').matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map(m => text(m[1]));
  const rows = [];
  for (const tr of table.split(/<tr\b/).slice(1)) {
    const slug = tr.match(/href="\/game\/([^"/?#]+)"/)?.[1];
    const title = text(tr.match(/<span class="t">([\s\S]*?)<\/span>/)?.[1]);
    if (!slug || !title) continue;
    // Adjacent elements in a cell become separate words: '<b>66K–250K</b><span>41,532 on Steam</span>' -> '66K–250K 41,532 on Steam'.
    const cells = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m => text(m[1].replace(/></g, '> <')));
    rows.push({
      rank: parseNum(cells[0]), slug, title,
      icon: tr.match(/<img src="(https:\/\/[^"]+)"/)?.[1] ?? null,
      src: tr.match(/^[^>]*data-src="([^"]+)"/)?.[1] ?? null,
      note: text(tr.match(/<span class="sub">([\s\S]*?)<\/span>\s*<\/span>\s*<\/a>/)?.[1]),
      cols: Object.fromEntries(heads.map((h, i) => [h, cells[i] ?? ''])),
    });
  }
  return rows;
}

/**
 * A /game/<slug> page -> { title, url, developer, released, platforms, players, twitch, boxes }.
 * `url` is the game's page on its own store (null for a game no store counts), `players` the live count, `twitch` the
 * Twitch viewers shown instead when the page is an estimate only, `boxes` every labelled figure on the page as
 * { [label]: { v, full } }: `v` is the headline text ('46B', '$980K–$7.4M', '150K–200K'), `full` the unrounded number
 * printed under it when there is one ('45,821,898,024'). Throws when the page is not the layout this reader knows.
 */
export function parseGamePage(html) {
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => { try { return JSON.parse(m[1]); } catch { return null; } }).find(o => o?.['@type'] === 'VideoGame');
  // A game no store counts shows Twitch viewers in the same big-number slot: that is `twitch`, never `players`.
  const twitch = parseNum(html.match(/<p class="label">Twitch right now<\/p>\s*<p class="value"[^>]*>([\d,]+)<\/p>/)?.[1]);
  const players = twitch == null ? parseNum(html.match(/<p class="value"[^>]*>([\d,]+)<\/p>/)?.[1]) : null;
  const boxes = {};
  for (const m of html.matchAll(/<p class="k">([\s\S]*?)<\/p>\s*<p class="v[^"]*">([\s\S]*?)<\/p>\s*<p class="s">([\s\S]*?)<\/p>/g)) boxes[text(m[1])] = { v: text(m[2]), full: m[3].match(/<span>([\d,]+)<\/span>/)?.[1] ?? null };
  for (const m of html.matchAll(/<span class="pl">(?:<a[^>]*>)?([^<]+)(?:<\/a>)?<\/span>[\s\S]*?<span class="pv"><b[^>]*>([^<]*)<\/b>/g)) boxes[text(m[1])] = { v: text(m[2]), full: null };
  if (!ld || (players == null && twitch == null) || !Object.keys(boxes).length) throw new Error('gamedata.live: trang game đổi cấu trúc (thiếu dữ liệu VideoGame, số người chơi hoặc các ô số liệu)');
  return { title: ld.name ?? null, url: ld.url ?? null, developer: ld.author?.name ?? null, released: ld.datePublished ?? null, platforms: ld.gamePlatform ?? [], players, twitch, boxes };
}