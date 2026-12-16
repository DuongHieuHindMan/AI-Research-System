// Douyu (斗鱼, CN): live rooms through the site's own list JSON (/japi/weblist/apinc/allpage/6/<page>; robots.txt only disallows /api/*, /room/*).
// `ol` is Douyu's popularity ("heat"), not a viewer count: summed per game and stored as an estimate. Only PC (cid1 1), mobile (9) and console (15) games.
import { getJson, sleep } from '../util.js';

const GAP_MS = Number(process.env.APPPULSE_TRENDS_DOUYU_GAP_MS) || 600;
const MAX_PAGES = Number(process.env.APPPULSE_TRENDS_DOUYU_MAX_PAGES) || 100; // rooms are sorted by heat; page 100 is already at heat ~100
const GAME_CIDS = new Set([1, 9, 15]);
// the biggest games under their international name so they join Twitch/Kick/Steam rows; anything else keeps the Chinese name
const ALIAS = { CS2: 'Counter-Strike 2', DOTA2: 'Dota 2', 英雄联盟: 'League of Legends', 魔兽世界: 'World of Warcraft', 无畏契约: 'VALORANT', 炉石传说: 'Hearthstone', DNF: 'Dungeon Fighter Online', 穿越火线: 'CrossFire', 三角洲行动: 'Delta Force', 流放之路2: 'Path of Exile 2', 王者荣耀: 'Honor of Kings', 和平精英: 'Peacekeeper Elite', 第五人格: 'Identity V', 燕云十六声: 'Where Winds Meet', 骑马与砍杀: 'Mount & Blade', 马里奥制造: 'Super Mario Maker' };

/** One list page -> game rooms [{ rid, room, nick, cid, game, heat }]; throws when the shape changed. */
export function parseRooms(json) {
  if (json?.error !== 0 || !Array.isArray(json?.data?.rl)) throw new Error('douyu: danh sách phòng đổi định dạng');
  const live = json.data.rl.filter(r => r.type === 1);
  const ok = live.filter(r => r.rid && typeof r.ol === 'number' && r.c2name); // a few rows per page are ads without a category
  if (live.length && !ok.length) throw new Error('douyu: phòng thiếu rid/ol/c2name (site đổi định dạng?)');
  return ok.map(r => ({ rid: r.rid, room: r.rn, nick: r.nn, cid: r.cid1, game: r.c2name, heat: r.ol })).filter(r => GAME_CIDS.has(r.cid) && r.game !== '热门游戏');
}

/** rooms -> one item per game: summed heat, live rooms, top 8 rooms by heat. */
export function aggregate(rooms) {
  const by = new Map();
  for (const r of rooms) {
    const g = by.get(r.game) ?? { game: ALIAS[r.game] ?? r.game, viewers: 0, hours: null, channels: 0, extra: { name_cn: r.game, url: `https://www.douyu.com/g_${encodeURIComponent(r.game)}`, streamers: [] } };
    g.viewers += r.heat; g.channels++;
    g.extra.streamers.push({ name: r.nick, url: `https://www.douyu.com/${r.rid}`, viewers: r.heat, title: r.room });
    by.set(r.game, g);
  }
  return [...by.values()].map(g => ({ ...g, extra: { ...g.extra, streamers: g.extra.streamers.sort((a, b) => b.viewers - a.viewers).slice(0, 8) } })).sort((a, b) => b.viewers - a.viewers);
}

export default {
  id: 'douyu',
  label: 'Douyu 斗鱼 (CN)',
  kind: 'stream',
  streamKind: 'estimate',
  order: 72,
  timeoutMs: 240000,
  async fetch() {
    const t0 = Date.now();
    const rooms = [], seen = new Set();
    let pages = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const json = await getJson(`https://www.douyu.com/japi/weblist/apinc/allpage/6/${page}`, { timeoutMs: 20000 });
      pages++;
      if (!json.data?.rl?.length) break;
      for (const r of parseRooms(json)) if (!seen.has(r.rid)) { seen.add(r.rid); rooms.push(r); }
      await sleep(GAP_MS);
    }
    const items = aggregate(rooms);
    if (!items.length) throw new Error('douyu: không có phòng game nào');
    return { items, report: [{ source: 'Douyu', count: items.length, error: null, requests: pages, ms: Date.now() - t0, note: `${rooms.length} phòng game` }] };
  },
};
