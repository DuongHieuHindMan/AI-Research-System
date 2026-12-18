// Steam queries (moved from src/db.js listSteam + the /api/steam/:id handler in server.js).
import { db, parseJson, withAppFigures } from '../../db.js';
import { fetchSteamDetail, steamImg } from './util.js';

const PAGE_SIZE = 50;
const like = q => `%${q.replace(/[!%_]/g, '!$&')}%`; // '!' escapes LIKE wildcards in the text

export function listSteam(params) {
  const list = params.get('list') || 'top';
  const tag = params.get('tag') || '';
  const tone = params.get('tone') || '';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || 'revenue';
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 50;

  const all = db.prepare('SELECT * FROM steam_games').all().map(r => ({
    id: r.id,
    title: r.title,
    developer: r.developer,
    list_type: r.list_type,
    capsule: r.capsule,
    hero: r.hero,
    released: r.released,
    price: r.price,
    review_summary: r.review_summary,
    review_tone: r.review_tone,
    review_count: r.review_count,
    tags: parseJson(r.tags_json, []),
    ccu: r.ccu,
    owners_est: r.owners_est,
    revenue_est: r.revenue_est,
    mobiles: parseJson(r.mobiles_json, []),
    ranks: parseJson(r.ranks_json, []),
    screenshots: parseJson(r.screenshots_json, []),
    description: r.description,
  }));

  const tags = [...new Set(all.flatMap(g => g.tags))].sort();
  let rows = all;
  if (list && list !== 'all' && list !== 'top') {
    if (list === 'indie') rows = rows.filter(g => g.list_type === 'indie' || g.tags.includes('Indie'));
    else if (list === 'trending') rows = rows.filter(g => g.list_type === 'trending' || g.ccu >= 15000);
    else rows = rows.filter(g => g.list_type === list);
  }
  if (tag) rows = rows.filter(g => g.tags.includes(tag));
  if (tone) rows = rows.filter(g => g.review_tone === tone);
  if (q) rows = rows.filter(g => g.title.toLowerCase().includes(q) || g.developer.toLowerCase().includes(q));

  const sign = dir === 'asc' ? 1 : -1;
  const val = g => (sort === 'released' ? (g.released || '') : sort === 'price' ? (g.price ?? 0) : sort === 'ccu' ? (g.ccu ?? 0) : sort === 'owners' ? (g.owners_est ?? 0) : (g.revenue_est ?? 0));
  rows.sort((a, b) => (val(a) < val(b) ? -sign : val(a) > val(b) ? sign : 0));

  return { total: rows.length, page, pageSize, tags, rows: rows.slice((page - 1) * pageSize, page * pageSize).map(g => ({ ...g, mobiles: withAppFigures(g.mobiles) })) };
}

/** Detail; when the stored tags are empty, fetches them live once and stores them. null = not found. */
export async function getSteamGame(id) {
  const r = db.prepare('SELECT * FROM steam_games WHERE id = ?').get(id);
  if (!r) return null;
  let tags = parseJson(r.tags_json, []);
  const shots = parseJson(r.screenshots_json, []);
  if (!tags.length) {
    const live = await fetchSteamDetail(id).catch(() => null);
    if (live?.tags?.length) { tags = live.tags; db.prepare('UPDATE steam_games SET tags_json = ? WHERE id = ?').run(JSON.stringify(tags), id); }
  }
  return {
    id: r.id, title: r.title, developer: r.developer, capsule: r.capsule ?? steamImg(r.id), hero: r.hero ?? steamImg(r.id),
    released: r.released, ...(r.last_update ? { updated: r.last_update, updated_title: r.last_update_title, updated_url: r.last_update_url } : {}),
    price: r.price, review_summary: r.review_summary, review_tone: r.review_tone,
    review_count: r.review_count, tags, ccu: r.ccu, owners_est: r.owners_est,
    revenue_est: r.revenue_est, mobiles: parseJson(r.mobiles_json, []), ranks: parseJson(r.ranks_json, []),
    screenshots: shots.length ? shots : [steamImg(r.id), steamImg(r.id, 'capsule_616x353.jpg')], description: r.description,
    trend: trendOf(r.id),
  };
}

// ---- Per-list views (GET /api/steam?tab=...), the estimate ranking and the compare drawer. All filtering, sorting and paging is SQL:
// steam_games holds the whole Steam catalog (100k+ apps).

/** The chips of the Steam section: `list` = steam_lists name (the chart's own rank order), none = every app. */
export const TABS = [
  { id: 'all', label: 'Tất cả (catalog)', list: null },
  { id: 'charts-played', label: 'Most Played', list: 'charts-played', note: 'Steam Charts (Valve) · top 100 theo CCU đỉnh trong ngày' },
  { id: 'charts-ccu', label: 'CCU live', list: 'charts-ccu', note: 'Steam CCU (Valve) · mọi app có người chơi đang online, xếp theo CCU live (đo hot mỗi lần sync, phần còn lại theo vòng)' },
  { id: 'sellers', label: 'Top Sellers', list: 'sellers', note: 'Steam Store · bán chạy theo doanh thu (Mỹ)' },
  { id: 'trending', label: 'New & Trending', list: 'trending', note: 'Steam Store · game mới ra mắt Steam xếp theo độ phổ biến (Mỹ) · cột Vì sao trending: tín hiệu AppPulse đo được' },
  { id: 'spy-2weeks', label: 'SteamSpy 2 tuần', list: 'spy-2weeks', note: 'SteamSpy · top 100 người chơi 2 tuần qua' },
  { id: 'spy-forever', label: 'SteamSpy all-time', list: 'spy-forever', note: 'SteamSpy · top 100 mọi thời đại' },
  { id: 'spy-owned', label: 'SteamSpy sở hữu', list: 'spy-owned', note: 'SteamSpy · top 100 lượt sở hữu' },
];

// Sort key -> SQL. Missing values go last either way; ties fall back to the list rank, then the title.
const SORT_SQL = {
  rank: 'l.rank', title: 'g.title COLLATE NOCASE', price: 'g.price', released: 'g.released', updated: 'g.last_update', ccu: 'g.ccu', owners: 'g.owners_est',
  revenue: 'g.revenue_est', reviews: 'g.review_count', copies: 'g.copies_est',
};

let tagCache = { key: '', tags: [] };
// shortcut: top 60 tags, recomputed when the table changes (COUNT|MAX(synced_at)); the json_each scan costs ~100 ms on 100k+ apps.
function topTags() {
  const v = db.prepare('SELECT COUNT(*) AS n, MAX(synced_at) AS t FROM steam_games').get(), key = `${v.n}|${v.t}`;
  if (tagCache.key !== key) tagCache = { key, tags: db.prepare('SELECT j.value AS tag FROM steam_games, json_each(tags_json) j GROUP BY j.value ORDER BY COUNT(*) DESC, j.value LIMIT 60').all().map(r => r.tag).sort() };
  return tagCache.tags;
}

const rowOf = r => ({
  id: r.id, title: r.title, developer: r.developer, capsule: r.capsule || steamImg(r.id), released: r.released, updated: r.last_update, updated_title: r.last_update_title, updated_url: r.last_update_url, price: r.price ?? 0, base_price: r.base_price, discount_pct: r.discount_pct ?? 0,
  review_summary: r.review_summary, review_tone: r.review_tone, review_count: r.review_count, tags: parseJson(r.tags_json, []),
  ccu: r.ccu, ccu_src: r.ccu_src, owners_est: r.owners_est, revenue_est: r.revenue_est, copies_est: r.copies_est, copies_src: r.copies_src,
  mobiles: withAppFigures(parseJson(r.mobiles_json, [])), rank: r.rank ?? null,
});
const COLS = 'g.id, g.title, g.developer, g.capsule, g.released, g.last_update, g.last_update_title, g.last_update_url, g.price, g.base_price, g.discount_pct, g.review_summary, g.review_tone, g.review_count, g.tags_json, g.ccu, g.ccu_src, g.owners_est, g.revenue_est, g.copies_est, g.copies_src, g.mobiles_json';

/**
 * GET /api/steam?tab=<id>&q=&tag=&tone=&sort=&dir=&page= : one list (or the whole catalog) filtered, sorted and paged in SQL.
 * `tabs` carries every chip with its row count; `sources` names the sources of the numbers (id -> label).
 */
export function listSteamTab(params, p) {
  const tab = TABS.find(t => t.id === params.get('tab')) ?? TABS[0];
  const tag = params.get('tag') || '', tone = params.get('tone') || '', q = (params.get('q') ?? '').trim().toLowerCase();
  const defSort = tab.list ? 'rank' : 'ccu';
  const sort = SORT_SQL[params.get('sort')] && (tab.list || params.get('sort') !== 'rank') ? params.get('sort') : defSort;
  const dir = (params.get('dir') ?? (sort === 'rank' || sort === 'title' ? 'asc' : 'desc')) === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const from = tab.list ? 'FROM steam_lists l JOIN steam_games g ON g.id = l.id' : 'FROM steam_games g';
  const where = [], args = [];
  if (tab.list) { where.push('l.list = ?'); args.push(tab.list); }
  if (tag) { where.push('g.tags_json LIKE ? ESCAPE \'!\''); args.push(like(JSON.stringify(tag))); }
  if (tone) { where.push('g.review_tone = ?'); args.push(tone); }
  if (q) { where.push("(g.title LIKE ? ESCAPE '!' OR g.developer LIKE ? ESCAPE '!')"); args.push(like(q), like(q)); }
  const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const col = SORT_SQL[sort];
  const order = `${['released', 'updated', 'copies'].includes(sort) ? `${col} IS NULL, ` : ''}${col} ${dir}, ${tab.list ? 'l.rank' : 'g.rowid'}`; // the last key is unique and index-ordered: no sort of the 100k+ ties

  const total = db.prepare(`SELECT COUNT(*) AS n ${from} ${cond}`).get(...args).n;
  const rows = db.prepare(`SELECT ${COLS}${tab.list ? ', l.rank AS rank' : ''} ${from} ${cond} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE).map(rowOf);
  if (tab.id === 'trending') {
    const why = trendReasons(rows.map(r => r.id));
    for (const r of rows) r.reasons = why.get(r.id) ?? [];
  }
  return { tab: tab.id, total, page, pageSize: PAGE_SIZE, tags: topTags(), ...tabCounts(), sources: sourceNames(p), rows };
}

// ---- Why a game is on New & Trending. Steam does not say: the chart is its own popularity ranking of recent releases. These are
// the signals AppPulse measures, strongest first; each { kind, ... } is worded by the UI (steam-ui.js reasonText).
const TREND_RANK = 'rank_new_trending';
const TREND_WINDOW = 7;          // days a growth is measured over (the oldest stored day inside it)
const CROSS_LISTS = [['sellers', 'Top Sellers'], ['charts-played', 'Most Played'], ['spy-2weeks', 'SteamSpy 2 tuần']];
const dayOf = ms => new Date(ms).toLocaleDateString('en-CA');
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** appids -> Map(id -> [reason...]); `today` (YYYY-MM-DD, local) is for tests. */
export function trendReasons(ids, today = dayOf(Date.now())) {
  const out = new Map(ids.map(id => [id, []]));
  if (!ids.length) return out;
  const marks = ids.map(() => '?').join(',');
  const games = db.prepare(`SELECT id, released, ccu, discount_pct, review_summary, review_count, last_update, last_update_title, last_update_url FROM steam_games WHERE id IN (${marks})`).all(...ids);
  const lists = db.prepare(`SELECT list, id, rank FROM steam_lists WHERE id IN (${marks}) AND list IN (${CROSS_LISTS.map(() => '?').join(',')})`).all(...ids, ...CROSS_LISTS.map(([l]) => l));
  // The chart's own movement: rank on its newest stored day against the day before it (only when an earlier day exists at all,
  // or the first sync would call every game a newcomer).
  const { last: rankDay, prev: prevDay } = db.prepare(`SELECT MAX(day) AS last, (SELECT MAX(day) FROM game_metrics WHERE platform = 'steam' AND metric = ? AND day < (SELECT MAX(day) FROM game_metrics WHERE platform = 'steam' AND metric = ?)) AS prev
    FROM game_metrics WHERE platform = 'steam' AND metric = ?`).get(TREND_RANK, TREND_RANK, TREND_RANK);
  const since = dayOf(Date.parse(`${today}T12:00:00`) - (TREND_WINDOW + 7) * 86400000);
  // per (game, metric, day): the highest value any source gave (ranks: the best, i.e. lowest)
  const series = new Map();
  for (const m of db.prepare(`SELECT game_id, metric, day, CASE WHEN metric = ? THEN MIN(value) ELSE MAX(value) END AS v FROM game_metrics
      WHERE platform = 'steam' AND game_id IN (${marks}) AND metric IN (?, 'ccu_peak', 'ccu_live', 'reviews_total') AND day >= ? GROUP BY game_id, metric, day ORDER BY day`).all(TREND_RANK, ...ids, TREND_RANK, since)) {
    const k = `${m.game_id}|${m.metric}`;
    if (!series.has(k)) series.set(k, []);
    series.get(k).push({ day: m.day, v: m.v });
  }
  // newest point against the oldest one at most TREND_WINDOW days before it: { from, to, days } or null
  const growth = (id, metric) => {
    const s = series.get(`${id}|${metric}`) ?? [], last = s.at(-1);
    const first = last && s.find(p => p.day < last.day && daysBetween(p.day, last.day) <= TREND_WINDOW);
    return first ? { from: first.v, to: last.v, days: daysBetween(first.day, last.day) } : null;
  };
  for (const g of games) {
    const why = out.get(g.id);
    for (const [list, label] of CROSS_LISTS) {
      const hit = lists.find(l => l.id === g.id && l.list === list);
      if (hit && hit.rank <= 100) why.push({ kind: 'list', list, label, rank: hit.rank });
    }
    if (prevDay) {
      const ranks = series.get(`${g.id}|${TREND_RANK}`) ?? [], now = ranks.find(p => p.day === rankDay), before = ranks.find(p => p.day === prevDay);
      if (now && !before) why.push({ kind: 'entered', since: prevDay });
      else if (now && before && before.v - now.v >= 3) why.push({ kind: 'climb', by: before.v - now.v, since: prevDay });
    }
    const ccu = growth(g.id, 'ccu_peak') ?? growth(g.id, 'ccu_live');
    if (ccu && ccu.to >= 100 && ccu.from > 0 && ccu.to >= ccu.from * 1.3) why.push({ kind: 'ccu_up', pct: Math.round((ccu.to / ccu.from - 1) * 100), from: ccu.from, to: ccu.to, days: ccu.days });
    else if (g.ccu >= 1000) why.push({ kind: 'ccu', ccu: g.ccu });
    const rev = growth(g.id, 'reviews_total');
    if (rev && rev.to - rev.from >= 100) why.push({ kind: 'reviews_up', added: rev.to - rev.from, days: rev.days });
    if (/overwhelmingly positive|very positive/i.test(g.review_summary ?? '') && g.review_count >= 50) why.push({ kind: 'acclaim', summary: g.review_summary, count: g.review_count });
    const age = g.released ? daysBetween(g.released, today) : null;
    if (age != null && age >= 0 && age <= 90) why.push({ kind: 'new', days: age, released: g.released });
    const patched = g.last_update ? daysBetween(g.last_update, today) : null;
    if (patched != null && patched >= 0 && patched <= 7) why.push({ kind: 'update', days: patched, title: g.last_update_title, url: g.last_update_url });
    if (g.discount_pct > 0) why.push({ kind: 'sale', pct: g.discount_pct });
  }
  return out;
}

/** { rank, reasons } of one app on New & Trending, or null when it is not on the chart (the detail drawer). */
export function trendOf(id) {
  const hit = db.prepare("SELECT rank FROM steam_lists WHERE list = 'trending' AND id = ?").get(id);
  return hit ? { rank: hit.rank, reasons: trendReasons([id]).get(id) } : null;
}

/** { tabs: every chip with its row count, estimates: games that have a copies / revenue estimate } for the chip row. */
function tabCounts() {
  const counts = Object.fromEntries(db.prepare('SELECT list, COUNT(*) AS n FROM steam_lists GROUP BY list').all().map(r => [r.list, r.n]));
  const all = db.prepare('SELECT COUNT(*) AS n FROM steam_games').get().n;
  const tabs = TABS.map(t => ({ id: t.id, label: t.label, note: t.note ?? 'Mọi app Steam đã đồng bộ (catalog đầy đủ: SteamSpy, Gamalytic, Steam Store…)', count: t.list ? (counts[t.list] ?? 0) : all }));
  return { tabs, estimates: { ...db.prepare('SELECT COUNT(CASE WHEN copies_est > 0 THEN 1 END) AS copies, COUNT(CASE WHEN revenue_sales_est > 0 THEN 1 END) AS revenue FROM steam_games').get() } };
}

const sourceNames = p => Object.fromEntries(p.sources.map(s => [s.id, s.label]));

// Estimate metrics of the top view: base metric -> what it counts.
const EST_METRICS = ['copies_sold', 'copies_sold_min', 'copies_sold_max', 'revenue_min', 'revenue_max', 'revenue_net_min', 'revenue_net_max'];

/**
 * GET /api/steam/top?by=copies|revenue&q=&page= : games ranked by a third-party sales estimate (the column the best source filled:
 * Gamalytic > Markan > gamedata.live for copies, gamedata.live > Markan for revenue), each with what every source says.
 */
export function listSteamTop(params, p) {
  const by = params.get('by') === 'revenue' ? 'revenue' : 'copies';
  const col = by === 'revenue' ? 'revenue_sales_est' : 'copies_est', src = by === 'revenue' ? 'revenue_src' : 'copies_src';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const where = [`${col} > 0`], args = [];
  if (q) { where.push("(title LIKE ? ESCAPE '!' OR developer LIKE ? ESCAPE '!')"); args.push(like(q), like(q)); }
  const cond = `WHERE ${where.join(' AND ')}`;
  const total = db.prepare(`SELECT COUNT(*) AS n FROM steam_games ${cond}`).get(...args).n;
  const base = db.prepare(`SELECT id, title, developer, capsule, price, review_summary, review_tone, review_count, ccu, copies_est, copies_src, revenue_sales_est, revenue_src, ${col} AS value, ${src} AS value_src
    FROM steam_games ${cond} ORDER BY ${col} DESC, rowid LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  // newest value of each estimate metric per (game, source), folded into { source: { copies: [lo, hi] | value, ... } }
  const latest = new Map();
  if (base.length) {
    const marks = base.map(() => '?').join(',');
    for (const m of db.prepare(`SELECT game_id, source, metric, value, kind, day FROM game_metrics WHERE platform = 'steam' AND game_id IN (${marks}) AND metric IN (${EST_METRICS.map(() => '?').join(',')}) ORDER BY day`).all(...base.map(r => r.id), ...EST_METRICS)) {
      latest.set(`${m.game_id}|${m.source}|${m.metric}`, m);
    }
  }
  const estimateOf = (id, source) => {
    const g = metric => latest.get(`${id}|${source}|${metric}`);
    const pair = base => (g(`${base}_min`) && g(`${base}_max`) ? [g(`${base}_min`).value, g(`${base}_max`).value] : null);
    const day = [...EST_METRICS.map(g)].filter(Boolean).map(m => m.day).sort().at(-1);
    const out = { source, day, copies: g('copies_sold')?.value ?? pair('copies_sold'), copies_kind: g('copies_sold') ? 'estimate' : 'band', revenue: pair('revenue'), revenue_net: pair('revenue_net') };
    return out.copies == null && !out.revenue && !out.revenue_net ? null : out;
  };
  const rows = base.map(r => ({
    id: r.id, title: r.title, developer: r.developer, capsule: r.capsule || steamImg(r.id), price: r.price ?? 0, review_summary: r.review_summary, review_tone: r.review_tone,
    review_count: r.review_count, ccu: r.ccu, value: r.value, value_src: r.value_src,
    estimates: ['gamalytic', 'gamedata', 'markan'].map(s => estimateOf(r.id, s)).filter(Boolean),
  }));
  return { by, total, page, pageSize: PAGE_SIZE, ...tabCounts(), sources: sourceNames(p), rows };
}

// Pages of each source for one app, built from the id (the shared games row only holds links that cannot be derived).
const LINKS = {
  'steam-store': id => `https://store.steampowered.com/app/${id}`,
  'steam-details': id => `https://store.steampowered.com/app/${id}`,
  'steam-charts': id => `https://steamcharts.com/app/${id}`,
  steamspy: id => `https://steamspy.com/app/${id}`,
  'steamspy-all': id => `https://steamspy.com/app/${id}`,
  gamalytic: id => `https://gamalytic.com/game/${id}`,
  markan: id => `https://markan.games/games/${id}/`,
};

/** GET /api/steam/ref/:id : { id, extra: { links }, history, labels, sources } for compareSection; { id: null } when the app is unknown. */
export function steamRef(p, id) {
  if (!db.prepare('SELECT 1 FROM steam_games WHERE id = ?').get(id)) return { id: null };
  const stored = parseJson(db.prepare("SELECT extra_json FROM games WHERE platform = 'steam' AND id = ?").get(id)?.extra_json, {});
  const history = db.prepare("SELECT day, metric, value, kind, source FROM game_metrics WHERE platform = 'steam' AND game_id = ? ORDER BY day, metric").all(id);
  const links = Object.fromEntries(Object.entries(LINKS).map(([s, f]) => [s, f(id)]));
  return { id, extra: { links: { ...links, ...stored.links } }, history, labels: p.metricLabels, sources: sourceNames(p) };
}
