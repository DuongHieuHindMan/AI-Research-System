// CCUCheck official API (https://ccucheck.com/docs): the live board + where games sit on Roblox's own charts.
// Unsigned = 60 requests/hour per IP, so a sync spends 3. With CCUCHECK_API_KEY in .env (free key, 1000/day) it reads
// more of the board and /games/{id} for the top games (votes, creator, created date, all-time peak).
import { attachIcons, cacheId, collector, universeIds } from '../lib.js';

const API = 'https://ccucheck.com/api/v1';
const key = () => process.env.CCUCHECK_API_KEY?.trim();

async function call(path) {
  const headers = { 'user-agent': 'AppPulse/1.0 (+https://github.com/tviethung)', accept: 'application/json' }; // the API refuses bare library user agents
  if (key()) headers.authorization = `Bearer ${key()}`;
  const r = await fetch(API + path, { headers, signal: AbortSignal.timeout(20000) });
  const o = await r.json().catch(() => null);
  if (!r.ok || !o?.data) throw new Error(`CCUCheck ${path.split('?')[0]}: HTTP ${r.status} ${o?.error?.message ?? ''}`.trim());
  return o.data;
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
    c.item({ id: g.place_id, genre: g.genre ?? g.category, developer: g.creator?.name, released: g.created_on_roblox });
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
    if (key()) for (const g of top.slice(0, 40)) details.push(await call(`/games/${g.place_id}`).catch(() => null));
    const { items, metrics } = parse(top, charts, details.filter(Boolean));
    for (const g of details) if (g?.universe_id) cacheId(db, g.place_id, g.universe_id);
    const uni = await universeIds(db, [...top.map(g => g.place_id), ...items.map(i => i.id)]); // most played first
    if (!uni.size) throw new Error('CCUCheck: không đổi được place id sang universe id (Roblox universes API lỗi)');
    if (uni.size < items.length) console.warn(`[roblox/ccucheck] ${items.length - uni.size}/${items.length} game chưa có universe id (Roblox cho 60 lần tra/phút): sẽ tra tiếp ở lần đồng bộ sau`);
    return {
      items: await attachIcons(items.filter(i => uni.has(i.id)).map(i => ({ ...i, id: uni.get(i.id) }))),
      metrics: metrics.filter(m => uni.has(m.game_id)).map(m => ({ ...m, game_id: uni.get(m.game_id) })),
    };
  },
};