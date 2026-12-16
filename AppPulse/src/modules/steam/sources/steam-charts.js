// Steam Charts (Valve's own API, no key, no robots.txt entry): two lists of 100 appids, exact numbers.
//   GetMostPlayedGames          top 100 by the day's peak players (peak_in_game, rank, last week's rank)
//   GetGamesByConcurrentPlayers top 100 by players online right now (concurrent_in_game); the full live ranking is steam-ccu's
// The API lists appids only; names, developers and release dates come from the store API (browse.js), 1-2 requests.
// Both lists are what the API serves: there is no further page to read.
import { fetchBrowse, fetchTagNames } from '../browse.js';
import { getJson } from '../util.js';

const BASE = 'https://api.steampowered.com/ISteamChartsService';
const rows = (json, name) => {
  const r = json?.response?.ranks;
  if (!Array.isArray(r) || !r.length || !r[0].appid || r[0].rank == null) throw new Error(`Steam Charts ${name}: thiếu response.ranks (cấu trúc đổi?)`);
  return r;
};

/** The two answers -> { items, metrics, lists }; `names` = browse items by id. Pure, so tests run on recorded answers. */
export function parse(mostPlayed, concurrent, names = new Map()) {
  const played = rows(mostPlayed, 'GetMostPlayedGames'), live = rows(concurrent, 'GetGamesByConcurrentPlayers');
  const by = new Map(), metrics = [];
  const item = id => { if (!by.has(id)) by.set(id, { id, ranks: [], links: { 'steam-charts': 'https://steamcharts.com/app/' + id } }); return by.get(id); };
  for (const r of played) {
    const id = String(r.appid), it = item(id);
    it.ranks.push({ country: 'us', chart: 'Most Played (Steam Charts)', rank: r.rank, delta: r.last_week_rank ? r.last_week_rank - r.rank : null });
    it.ccu = Math.max(it.ccu ?? 0, r.peak_in_game || 0);
    metrics.push({ game_id: id, metric: 'rank_most_played', value: r.rank, kind: 'rank' }, { game_id: id, metric: 'ccu_peak', value: r.peak_in_game, kind: 'exact' });
  }
  for (const r of live) {
    const id = String(r.appid), it = item(id);
    it.ranks.push({ country: 'us', chart: 'Concurrent Players (Live)', rank: r.rank, delta: null });
    it.ccu = Math.max(it.ccu ?? 0, r.peak_in_game || 0, r.concurrent_in_game || 0);
    metrics.push({ game_id: id, metric: 'ccu_live', value: r.concurrent_in_game, kind: 'exact' });
    if (!played.some(p => String(p.appid) === id)) metrics.push({ game_id: id, metric: 'ccu_peak', value: r.peak_in_game, kind: 'exact' });
  }
  const items = [...by.values()].map(it => ({ ...it, ...names.get(it.id) })).filter(it => it.title);
  const known = new Set(items.map(i => i.id));
  const ids = rs => rs.map(r => String(r.appid)).filter(id => known.has(id));
  return { items, metrics: metrics.filter(m => known.has(m.game_id)), lists: { 'charts-played': ids(played), /* 'charts-ccu' + rank_ccu_live belong to steam-ccu (all apps, not the top 100) */ } };
}

export default {
  id: 'steam-charts', label: 'Steam Charts (Valve)', order: 10, timeoutMs: 60000,
  async fetch() {
    const [mostPlayed, concurrent] = await Promise.all([getJson(`${BASE}/GetMostPlayedGames/v1/`), getJson(`${BASE}/GetGamesByConcurrentPlayers/v1/`)]);
    const ids = [...new Set([...rows(mostPlayed, 'GetMostPlayedGames'), ...rows(concurrent, 'GetGamesByConcurrentPlayers')].map(r => String(r.appid)))];
    const { items } = await fetchBrowse(ids, await fetchTagNames());
    return parse(mostPlayed, concurrent, new Map(items.map(i => [i.id, i])));
  },
};
