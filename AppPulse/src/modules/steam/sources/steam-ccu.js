// Steam live CCU for every alive app (Valve, no key): ISteamUserStats/GetNumberOfCurrentPlayers/v1?appid=<id> -> exact player_count.
// (ISteamChartsService/GetGamesByConcurrentPlayers always answers 100 rows, so steam-charts alone capped the CCU ranking.)
// Candidates ("alive"): apps on any steam_lists list, or copies_est >= 1000, or positive+negative reviews >= 50, or a previous ccu > 0.
// The set is ~57k apps on the live DB (copies_est >= 1000 alone is 56k) = ~20 min at the measured ~47 requests/s, so each sync measures
//   1. HOT  = on a list or ccu > 0 (~7k), ccu desc, every sync (they hold the ranking);
//   2. COLD = the rest, by appid from a cursor in steam_state (`ccu.next`), until the time budget ends; the next sync goes on, a new round at the end.
// An app that gets players moves to HOT by itself. Owns: list `charts-ccu` (every measured app with ccu > 0, rank over this run's
// measurements), metrics ccu_live + rank_ccu_live, and steam_games.ccu (priority over steam-charts, which keeps ccu_peak / Most Played).
// Knobs: APPPULSE_STEAM_CCU_CONCURRENCY (16, halved on HTTP 429), APPPULSE_STEAM_CCU_MAX (apps per sync, default all),
// APPPULSE_STEAM_CCU_BUDGET_S (600 s per sync; HOT is cut by it too, then its unmeasured apps drop off the list until the next sync).
import { getJson, knob, sleep } from '../util.js';

const URL = id => `https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${id}`;
const CONCURRENCY = knob('APPPULSE_STEAM_CCU_CONCURRENCY', 16);
const MAX = knob('APPPULSE_STEAM_CCU_MAX');
const BUDGET_S = knob('APPPULSE_STEAM_CCU_BUDGET_S', 600);

const ALIVE = 'id IN (SELECT id FROM steam_lists) OR copies_est >= 1000 OR COALESCE(positive, 0) + COALESCE(negative, 0) >= 50 OR ccu > 0';
const HOT = 'id IN (SELECT id FROM steam_lists) OR ccu > 0';

/** { hot: ids by last ccu desc, cold: ids after the cursor by appid (wraps to the start when none is left) }. */
export function candidates(db, cursor = 0) {
  const hot = db.prepare(`SELECT id FROM steam_games WHERE ${HOT} ORDER BY ccu DESC, CAST(id AS INTEGER)`).all().map(r => r.id);
  const cold = db.prepare(`SELECT id FROM steam_games WHERE (${ALIVE}) AND NOT (${HOT}) ORDER BY CAST(id AS INTEGER)`).all().map(r => r.id);
  const after = cold.filter(id => Number(id) > cursor);
  return { hot, cold: after.length ? after : cold };
}

/** One app's live players: a number (0 only when Valve says result 1), null when unreadable. 429 halves the shared limit and retries. */
async function measure(id, gate) {
  for (let n = 1; n <= 4; n++) {
    try {
      const r = (await getJson(URL(id), { tries: 1, ms: 15000 }))?.response;
      return r?.result === 1 && Number.isInteger(r.player_count) ? r.player_count : null;
    } catch (e) {
      if (e.status === 429) gate.limit = Math.max(1, gate.limit >> 1);
      else if (e.status && e.status < 500) return null; // 4xx (not 429): this appid has no answer
      await sleep(1000 * n);
    }
  }
  return null;
}

/** Measures `ids` in order with up to gate.limit requests in flight until the deadline; -> { done: [[id, ccu]], started, failed }. */
export async function run(ids, { limit = CONCURRENCY, deadline = Infinity, max = Infinity } = {}) {
  const gate = { limit }, done = [], total = Math.min(ids.length, max);
  let next = 0, failed = 0;
  const worker = async w => {
    while (next < total && Date.now() < deadline) {
      while (w >= gate.limit && next < total && Date.now() < deadline) await sleep(200); // a worker above the (lowered) limit idles until the list ends
      if (next >= total || Date.now() >= deadline) break;
      const id = ids[next++], ccu = await measure(id, gate);
      if (ccu == null) failed++; else done.push([id, ccu]);
    }
  };
  await Promise.all(Array.from({ length: limit }, (_, w) => worker(w)));
  return { done, started: next, failed, limit: gate.limit };
}

/** Measurements -> { items, metrics, lists } : ranks over the apps with ccu > 0 (ties by order read, i.e. the hot order). Pure. */
export function parse(done) {
  const live = done.filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
  return {
    items: done.map(([id, ccu]) => ({ id, ccu })),
    metrics: live.flatMap(([id, ccu], i) => [{ game_id: id, metric: 'ccu_live', value: ccu, kind: 'exact' }, { game_id: id, metric: 'rank_ccu_live', value: i + 1, kind: 'rank' }]),
    lists: { 'charts-ccu': live.map(([id]) => id) },
  };
}

export default {
  id: 'steam-ccu', label: 'Steam CCU live (Valve, mọi app)', order: 15, bulk: true,
  timeoutMs: (Number.isFinite(BUDGET_S) ? BUDGET_S : 3600) * 1000 + 120000,
  async fetch({ db }) {
    const cursor = Number(db.prepare("SELECT value FROM steam_state WHERE key = 'ccu.next'").get()?.value) || 0;
    const { hot, cold } = candidates(db, cursor);
    const t0 = Date.now(), deadline = t0 + BUDGET_S * 1000;
    const out = await run([...hot, ...cold], { deadline, max: MAX });
    if (out.started && out.failed > out.started / 2) throw new Error(`Steam CCU: ${out.failed}/${out.started} app không đọc được (API đổi hoặc bị chặn?)`);
    const coldRead = Math.max(0, out.started - hot.length);
    const lastCold = coldRead ? cold[coldRead - 1] : null;
    const end = coldRead >= cold.length; // the round reached the last app: the next one starts from 0
    const state = { 'ccu.next': end ? '0' : (lastCold ?? String(cursor)) };
    return { ...parse(out.done), state, note: `đo ${out.started}/${hot.length + cold.length} app (hot ${Math.min(out.started, hot.length)}/${hot.length}, cold ${coldRead}/${cold.length}), ${out.done.filter(d => d[1] > 0).length} có người chơi, lỗi ${out.failed}, ${Math.round((Date.now() - t0) / 1000)}s, luồng ${out.limit}${end ? '; hết vòng cold' : ''}` };
  },
};
