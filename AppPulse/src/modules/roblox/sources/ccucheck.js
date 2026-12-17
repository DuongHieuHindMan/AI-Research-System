// CCUCheck official API (https://ccucheck.com/docs): the live board + where games sit on Roblox's own charts.
// Unsigned = 60 requests/hour per IP, so a sync spends 3. With CCUCHECK_API_KEY in .env (free key, 1000/day) it reads
// more of the board. /games/{id} (created + last updated on Roblox, votes, creator, all-time peak) costs one request per game,
// so a sync reads APPPULSE_CCUCHECK_DETAILS of them (default 15 unsigned: 3 + 15 stays under 60/h for 3 syncs an hour; 40 with a key):
// top games never read first, then the stalest read (not within 3 days). A rate-limited answer ends the details, never the source.
import { attachIcons, cacheId, collector, universeIds } from '../lib.js';

const API = 'https://ccucheck.com/api/v1';
const key = () => process.env.CCUCHECK_API_KEY?.trim();
const DAY = /^20\d\d-\d\d-\d\d/; // CCUCheck sends real dates; Roblox's own API logged out sends 0001-01-01 placeholders
const RECHECK_MS = 3 * 864e5;

async function call(path) {
  const headers = { 'user-agent': 'AppPulse/1.0 (+https://github.com/tviethung)', accept: 'application/json' }; // the API refuses bare library user agents
  if (key()) headers.authorization = `Bearer ${key()}`;
  const r = await fetch(API + path, { headers, signal: AbortSignal.timeout(20000) });
  const o = await r.json().catch(() => null);
  if (!r.ok || !o?.data) throw new Error(`CCUCheck ${path.split('?')[0]}: HTTP ${r.status} ${o?.error?.message ?? ''}`.trim());
  return o.data;
}

/** Top games whose page is worth a request now: never read first (board order), then the stalest read, none read within 3 days; at most APPPULSE_CCUCHECK_DETAILS. */
export function pickDetails(db, top, now = Date.now()) {
  const env = process.env.APPPULSE_CCUCHECK_DETAILS, max = env && Number(env) >= 0 ? Number(env) : (key() ? 40 : 15);
  const read = new Map(db.prepare("SELECT substr(url, 30) AS place, json_extract(extra_json, '$.details_at') AS at FROM games WHERE platform = 'roblox' AND url LIKE 'https://www.roblox.com/games/_%'").all().map(r => [r.place, r.at]));
  const age = g => read.get(String(g.place_id)) ?? '';
  return top.filter(g => !age(g) || now - Date.parse(age(g)) >= RECHECK_MS).map((g, i) => [g, i]).sort((a, b) => age(a[0]).localeCompare(age(b[0])) || a[1] - b[1]).slice(0, max).map(x => x[0]);
}

/** API payloads -> { items, metrics } keyed by PLACE id (the lists carry no universe id); fetch() re-keys them. */
export function parse(top, charts, details = []) {
  const c = collector();
  const game = g => c.item({ id: g.place_id, title: g.name, url: `https://www.roblox.com/games/${g.place_id}`, extra: { links: { ccucheck: g.link ?? `https://ccucheck.com/games/${g.place_id}` } } });
  for (const ch of charts) {
    for (const e of ch.entries ?? []) {
      if (!e.game?.place_id || !e.game.name) continue; // hidden entries: not on CCUCheck yet
      game(e.game);
      c.add(e.game.place_id, `rank_${ch.key.replaceAll('-', '_')}`, e.rank, 'rank');
      c.add(e.game.place_id, 'ccu', e.players);
    }
  }
  for (const g of [...top, ...details]) {
    if (!g.place_id || !g.name) continue;
    game(g);
    const day = v => (DAY.test(v) ? v.slice(0, 10) : null);
    c.item({ id: g.place_id, genre: g.genre ?? g.category, developer: g.creator?.name, released: day(g.created_on_roblox) });
    // details_at: when this game's page was read, so the next sync asks the stalest ones first
    if (day(g.updated_on_roblox)) c.item({ id: g.place_id, extra: { links: { ccucheck: g.link ?? `https://ccucheck.com/games/${g.place_id}` }, updated: day(g.updated_on_roblox), updated_src: 'ccucheck', details_at: new Date().toISOString().slice(0, 10) } });
    c.add(g.place_id, 'ccu', g.players_now);
    c.add(g.place_id, 'visits', g.visits);
    c.add(g.place_id, 'favorites', g.favourites);
    c.add(g.place_id, 'like_percent', g.likes_percent);
    c.add(g.place_id, 'likes', g.likes);
    c.add(g.place_id, 'dislikes', g.dislikes);
    c.add(g.place_id, 'all_time_peak_ccu', g.all_time_peak?.players);
  }
  return c.done();
}

export default {
  id: 'ccucheck', label: 'CCUCheck', order: 40, timeoutMs: 90000,
  async fetch({ db }) {
    const top = [];
    for (let offset = 0; offset < (key() ? 500 : 200); offset += 100) top.push(...await call(`/top?limit=100&offset=${offset}`));
    if (!top.length) throw new Error('CCUCheck /top trả về rỗng');
    const charts = await call('/charts?limit=100');
    const details = [];
    for (const g of pickDetails(db, top)) {
      try { details.push(await call(`/games/${g.place_id}`)); } catch (e) { console.warn(`[roblox/ccucheck] dừng đọc chi tiết sau ${details.length} game: ${e.message}`); break; }
    }
    const { items, metrics } = parse(top, charts, details);
    for (const g of details) if (g.universe_id) cacheId(db, g.place_id, g.universe_id);
    const uni = await universeIds(db, [...top.map(g => g.place_id), ...items.map(i => i.id)]); // most played first
    if (!uni.size) throw new Error('CCUCheck: không đổi được place id sang universe id (Roblox universes API lỗi)');
    if (uni.size < items.length) console.warn(`[roblox/ccucheck] ${items.length - uni.size}/${items.length} game chưa có universe id (Roblox cho 60 lần tra/phút): sẽ tra tiếp ở lần đồng bộ sau`);
    return {
      items: await attachIcons(items.filter(i => uni.has(i.id)).map(i => ({ ...i, id: uni.get(i.id) }))),
      metrics: metrics.filter(m => uni.has(m.game_id)).map(m => ({ ...m, game_id: uni.get(m.game_id) })),
    };
  },
};