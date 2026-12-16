// PlayStation release dates. The store lists (categoryGridRetrieve) carry none; the product page's __NEXT_DATA__ does
// (Product.releaseDate, an ISO instant). Its GraphQL operations are persisted-query-only (hashes are not in the page), so one
// product page (~65 KB gzipped) per game is the cheapest keyless way. Filled incrementally: rows that already have a date are
// skipped, the rest go by a cursor (`ps.dates.next` in console_state) so a sync reads at most APPPULSE_PS_DATES_PER_SYNC pages.
// Knobs: APPPULSE_PS_DATES_PER_SYNC (1500), APPPULSE_PS_DATES_CONCURRENCY (4), APPPULSE_PS_DATES_BUDGET_S (300).
import { getText, sleep } from './util.js';

const num = (name, d) => (process.env[name] && Number(process.env[name]) >= 0 ? Math.floor(Number(process.env[name])) : d); // 0 = off
const PER_SYNC = () => num('APPPULSE_PS_DATES_PER_SYNC', 1500);
const CONCURRENCY = () => num('APPPULSE_PS_DATES_CONCURRENCY', 4);
const BUDGET_S = () => num('APPPULSE_PS_DATES_BUDGET_S', 300);

/** Product page HTML -> 'YYYY-MM-DD' of its first Product.releaseDate, null when the page has none. Throws when it is not a store page. */
export function parseReleaseDate(html) {
  if (!html.includes('__NEXT_DATA__')) throw new Error('PS product page: đổi cấu trúc (thiếu __NEXT_DATA__)');
  return html.match(/"releaseDate":"(\d{4}-\d{2}-\d{2})T[\d:.]+Z"/)?.[1] ?? null;
}

/** Ids still without a date, after the cursor in id order (wraps to the start when none is left). */
export const pending = (rows, cursor = '') => {
  const ids = rows.filter(r => !r.released).map(r => r.id).sort();
  const after = ids.filter(id => id > cursor);
  return after.length ? after : ids;
};

/**
 * Fills `items` (console rows, platform ps) in place: dates stored by earlier syncs first, then up to PER_SYNC pages for the rest.
 * -> { state, note }. Best effort: a page that fails is skipped (429 halves the workers); never throws, so the catalog still saves.
 */
export async function fillDates(db, items) {
  const old = new Map(db.prepare("SELECT id, released FROM console_games WHERE platform = 'ps' AND released IS NOT NULL").all().map(r => [r.id, r.released]));
  for (const g of items) g.released ??= old.get(g.id) ?? null;
  const cursor = db.prepare("SELECT value FROM console_state WHERE key = 'ps.dates.next'").get()?.value ?? '';
  const byId = new Map(items.map(g => [g.id, g]));
  const todo = pending(items, cursor).slice(0, PER_SYNC());
  const deadline = Date.now() + BUDGET_S() * 1000, t0 = Date.now();
  let next = 0, got = 0, failed = 0, limit = CONCURRENCY();
  const worker = async w => {
    while (next < todo.length && Date.now() < deadline) {
      while (w >= limit && next < todo.length && Date.now() < deadline) await sleep(200); // a worker above the (lowered) limit idles until the list ends
      if (next >= todo.length || Date.now() >= deadline) break;
      const id = todo[next++];
      try {
        const day = parseReleaseDate(await getText(byId.get(id).store_url, { headers: { 'accept-language': 'en-US' } }));
        if (day) { byId.get(id).released = day; got++; }
      } catch (e) {
        failed++;
        if (/HTTP 429/.test(e.message)) { limit = Math.max(1, limit >> 1); await sleep(3000); }
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, (_, w) => worker(w)));
  const left = items.filter(g => !g.released).length;
  return {
    state: { 'ps.dates.next': next ? todo[next - 1] : cursor },
    note: `ngày ra mắt PS: hỏi ${next}/${todo.length} trang, có ngày ${got}, lỗi ${failed}, còn thiếu ${left}/${items.length}, ${Math.round((Date.now() - t0) / 1000)}s, luồng ${limit}`,
  };
}
