// SteamSpy full catalog: request=all&page=N, 1000 apps per page, ~80+ pages. SteamSpy documents "all" as 1 request per 60 s
// and, when probed (2026-12-16), failed many pages ("Connection failed: Too many connections" with HTTP 200, or HTTP 500) while
// others answered at once, so the crawl is incremental: each sync reads APPPULSE_STEAMSPY_ALL_PAGES pages (default 4, `all` =
// until the catalog ends) PAUSE_MS apart and goes on from a cursor kept in steam_state. Nothing is ever deleted, so a partial sync
// is safe: apps read stay stored, a page that failed is queued in `retry` and tried again first next sync (dropped after
// MAX_TRIES failures: its apps keep the data of their other sources). Only an empty page (`{}`) means the catalog ended; the
// next sync then starts a new round from page 0 to refresh the numbers. When no page of a sync could be read the source still
// answers (0 apps, `note` says why) so the failure counts are stored and the crawl moves on instead of retrying one dead page
// forever. Keys in steam_state: spyall.next, spyall.retry (json { page: failures }).
import { parseSpy, SLOW } from '../spy.js';
import { getJson, knob, sleep } from '../util.js';

const PAGES = knob('APPPULSE_STEAMSPY_ALL_PAGES', 4);
const PAUSE_MS = knob('APPPULSE_STEAMSPY_ALL_PAUSE_MS', 61000);
const MAX_TRIES = 3;
const MAX_PAGE = 400; // safety stop if the answer never turns empty

/** The crawl state out of steam_state rows ({ key: value }): { next, retry: { page: failures } }. */
export function readCursor(state) {
  const next = Number(state['spyall.next']);
  let retry = {};
  try { retry = JSON.parse(state['spyall.retry'] ?? '{}') ?? {}; } catch { retry = {}; }
  return { next: Number.isInteger(next) && next >= 0 ? next : 0, retry };
}

/**
 * Plans and runs one sync's pages. `getPage(n)` -> parsed { items, metrics, ids } (throws on failure).
 * Returns { items, metrics, state, read, failed, end, lastError }: `state` = the keys to store.
 */
export async function crawl(getPage, cursor, { pages = PAGES, pause = () => sleep(PAUSE_MS) } = {}) {
  let { next } = cursor;
  const retry = { ...cursor.retry }, queue = Object.keys(retry).map(Number);
  const items = [], metrics = [], read = [], failed = [];
  let end = false, attempts = 0, lastError;
  while (attempts < pages && !end && (queue.length || next < MAX_PAGE)) {
    const page = queue.length ? queue.shift() : next++;
    if (attempts++) await pause();
    try {
      const out = await getPage(page);
      if (!out.ids.length) { // empty page: the catalog ended (a retried page that is empty just drops out)
        delete retry[page];
        if (!queue.length && page === next - 1) { end = true; next = 0; }
        continue;
      }
      delete retry[page];
      items.push(...out.items); metrics.push(...out.metrics); read.push(page);
    } catch (err) {
      lastError = err; failed.push(page);
      retry[page] = (retry[page] ?? 0) + 1;
      if (retry[page] >= MAX_TRIES) delete retry[page];
    }
  }
  return { items, metrics, read, failed, end, lastError, state: { 'spyall.next': String(next), 'spyall.retry': JSON.stringify(retry) } };
}

export default {
  id: 'steamspy-all', label: 'SteamSpy (toàn bộ catalog)', order: 30, bulk: true, sparse: SLOW,
  timeoutMs: Number.isFinite(PAGES) ? PAGES * (PAUSE_MS + 25000) + 60000 : 1800000,
  async fetch({ db }) {
    const state = Object.fromEntries(db.prepare("SELECT key, value FROM steam_state WHERE key LIKE 'spyall.%'").all().map(r => [r.key, r.value]));
    const out = await crawl(async page => parseSpy(await getJson(`https://steamspy.com/api.php?request=all&page=${page}`, { tries: 1, ms: 40000 }), 'steamspy-all'), readCursor(state));
    return { items: out.items, metrics: out.metrics, state: out.state, note: `đọc trang ${out.read.join(',') || 'không có'}${out.failed.length ? `; lỗi trang ${out.failed.join(',')} (${out.lastError.message})` : ''}${out.end ? '; hết catalog, vòng mới từ trang 0' : ''}` };
  },
};
