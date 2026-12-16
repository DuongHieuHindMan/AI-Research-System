// SteamSpy ranked lists (steamspy.com/api.php, no key, robots.txt allows everything; documented limit 1 request/second):
//   top100in2weeks  most played in the last two weeks      top100forever  most played of all time
//   top100owned     most owned (Steam's own owner counts are private: SteamSpy estimates them from review/profile samples)
// Each answer is 100 apps; SteamSpy serves no longer list under these names. `request=genre` / `request=tag` answered `{}` when
// probed (2026-12-16), so they are not used: a list that comes back empty fails the source instead of storing nothing.
import { parseSpy, SLOW } from '../spy.js';
import { getJson, sleep } from '../util.js';

const LISTS = [['top100in2weeks', 'spy-2weeks'], ['top100forever', 'spy-forever'], ['top100owned', 'spy-owned']];
const PAUSE_MS = 1100;

export default {
  id: 'steamspy', label: 'SteamSpy (top 100)', order: 20, timeoutMs: 90000, sparse: SLOW,
  async fetch() {
    const items = new Map(), metrics = [], lists = {};
    for (const [i, [request, list]] of LISTS.entries()) {
      if (i) await sleep(PAUSE_MS);
      const out = parseSpy(await getJson(`https://steamspy.com/api.php?request=${request}`, { tries: 2 }), 'steamspy');
      if (!out.ids.length) throw new Error(`SteamSpy ${request}: danh sách rỗng`);
      lists[list] = out.ids;
      out.items.forEach((it, n) => { it.ranks = [{ country: 'us', chart: `SteamSpy ${request}`, rank: n + 1, delta: null }]; });
      for (const it of out.items) items.set(it.id, { ...items.get(it.id), ...it, ranks: [...(items.get(it.id)?.ranks ?? []), ...it.ranks] });
      for (const [n, id] of out.ids.entries()) metrics.push({ game_id: id, metric: `rank_${list.replace('-', '_')}`, value: n + 1, kind: 'rank' });
      metrics.push(...out.metrics);
    }
    // the same app in several lists repeats its per-app metrics: keep one row per (game, metric)
    const seen = new Set();
    return { items: [...items.values()], metrics: metrics.filter(m => !seen.has(`${m.game_id}|${m.metric}`) && seen.add(`${m.game_id}|${m.metric}`)), lists };
  },
};
