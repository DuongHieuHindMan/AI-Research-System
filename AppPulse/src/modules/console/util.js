// Helpers shared by the Console sources only.

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parsePriceUsd(str) {
  if (!str) return 0;
  if (/free/i.test(str)) return 0;
  const m = String(str).replace(/,/g, '').match(/[\d.]+/);
  return m ? Number(m[0]) : 0;
}

export function parseDiscountPct(str) {
  if (!str) return 0;
  const m = String(str).match(/(\d+)\s*%/);
  return m ? Number(m[1]) : 0;
}

export function toIsoDay(str) {
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-CA');
}

/**
 * One id for a game across stores and reference sources: 'Mario Kart™ World' -> 'mario-kart-world'. Marks, accents,
 * apostrophes and bracketed store notes ('(Xbox One)', '(Game Preview)') go; edition words stay, so 'X Deluxe Edition'
 * is not 'X'. '' for a title with no Latin letters or digits: the caller skips it.
 */
export const titleKey = s => String(s ?? '').replace(/[®™©'’]|\([^)]*\)|\[[^\]]*\]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Text of an HTML fragment (tags dropped, whitespace collapsed). */
export const stripTags = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();

/** Body of a URL as text; throws with the host and path on a non-2xx answer. */
export async function getText(url, init = {}, ms = 20000) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': UA, ...init.headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}${new URL(url).pathname}`);
  return r.text();
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Optional global cap on items per store list (env CONSOLE_MAX_ITEMS; unset or 0 = the whole catalog).
export const MAX_ITEMS = Number(process.env.CONSOLE_MAX_ITEMS) || Infinity;

/** JSON of a URL; retries a network error, a timeout, HTTP 429 and 5xx (waits 2 s, 4 s...), throws with host and path otherwise. */
export async function getJson(url, init = {}, { ms = 20000, tries = 3 } = {}) {
  for (let n = 1; ; n++) {
    let err;
    try {
      const r = await fetch(url, { ...init, headers: { 'user-agent': UA, ...init.headers }, signal: AbortSignal.timeout(ms) });
      if (r.ok) return await r.json();
      err = new Error(`HTTP ${r.status} ${new URL(url).host}${new URL(url).pathname}`);
      err.retry = r.status === 429 || r.status >= 500;
    } catch (e) { err = e; err.retry = true; }
    if (!err.retry || n >= tries) throw err;
    await sleep(2000 * n);
  }
}

/** fn over items with `n` workers (+ `pause` ms after each call); results keep the item order; the first failure stops the other workers and rejects. */
export async function mapPool(items, n, fn, pause = 0) {
  const out = new Array(items.length);
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i], i); } catch (e) { failed = true; throw e; }
      if (pause) await sleep(pause);
    }
  }));
  return out;
}

/**
 * A whole paged list as [[row, rank]...] (rank = position in the store's own order, from 1). `getPage(offset)` -> { total, rows };
 * page 0 gives the total, the other pages run on `n` workers. Any page that fails or comes back empty before the total rejects:
 * a truncated list must never replace a good one. Stops at MAX_ITEMS.
 */
export async function fetchAllPages(getPage, size, n, pause = 0) {
  const first = await getPage(0);
  const total = Math.min(first.total, MAX_ITEMS);
  const offsets = [];
  for (let o = size; o < total; o += size) offsets.push(o);
  const rest = await mapPool(offsets, n, async o => {
    const { rows } = await getPage(o);
    if (!rows.length) throw new Error(`trang offset ${o} rỗng (tổng ${total})`);
    return rows;
  }, pause);
  return [first.rows, ...rest].flatMap((rows, i) => rows.map((row, j) => [row, i * size + j + 1])).slice(0, total);
}
