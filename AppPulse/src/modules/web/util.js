// Helpers shared by the Web Game sources only.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** One id for a game across portals: 'Subway Surfers!' -> 'subway-surfers'. '' when the title has no Latin letters/digits. */
export const titleKey = s => String(s ?? '').replace(/[®™©'’]|\([^)]*\)|\[[^\]]*\]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Page/size cap for a source, set with APPPULSE_WEB_<NAME>; default is no cap (crawl until the site stops). */
export const knob = (name, dflt = Infinity) => {
  const n = Number(process.env[`APPPULSE_WEB_${name}`]);
  return n > 0 ? n : dflt;
};

export function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tagText(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

export function toIsoDay(str) {
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10); // UTC day: the feeds are GMT, a local day shifted late-evening posts by one
}

// A busy portal answers a 5xx or drops the connection now and then (GameDistribution: one 504 at page 113 of 220
// ended a crawl, 2026-12-17): those are retried like a rate limit instead of ending the listing there.
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/** Body of a URL; 429/5xx and network errors wait (Retry-After, max 30 s) and retry twice; other failures throw with `.status`. */
export async function getText(url, { headers, retries = 2, timeoutMs = 30000 } = {}) {
  for (let a = 0; ; a++) {
    let r;
    try {
      r = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (a < retries) { await sleep(5000 * (a + 1)); continue; }
      throw err;
    }
    if (r.ok) return r.text();
    if (RETRY_STATUS.has(r.status) && a < retries) {
      await sleep(Math.min(30, Number(r.headers.get('retry-after')) || 5 * (a + 1)) * 1000);
      continue;
    }
    const u = new URL(url);
    throw Object.assign(new Error(`HTTP ${r.status} ${u.host}${u.pathname}`), { status: r.status });
  }
}

export async function getJson(url, name) {
  const text = await getText(url);
  try { return JSON.parse(text); } catch { throw new Error(`${name}: không phải JSON (cấu trúc đổi?)`); }
}

/**
 * Pages 1.. of a listing through fetchPage(n) -> rows[]; stops at an empty page, a 404, or `max`.
 * A failure on a later page keeps what was read so far (a 429 mid-crawl must not lose 100 pages); on page 1 it throws.
 */
export async function paged(fetchPage, { max = Infinity, delayMs = 200, concurrency = 1, name = 'web', budgetMs = Infinity } = {}) {
  const out = [], t0 = Date.now();
  let pages = 0;
  // budgetMs: stop (keeping what was read) before the source's own timeout would throw everything away
  for (let n = 1; n <= max && Date.now() - t0 < budgetMs;) {
    const nums = Array.from({ length: Math.min(concurrency, max - n + 1) }, (_, i) => n + i);
    const res = await Promise.allSettled(nums.map(fetchPage));
    let end = false;
    for (const r of res) {
      if (r.status === 'rejected') {
        if (!pages) throw r.reason;
        if (![400, 404].includes(r.reason?.status)) console.warn(`[web/${name}] dừng sau ${pages} trang: ${r.reason?.message}`);
        end = true;
        break;
      }
      if (!r.value.length) { end = true; break; }
      out.push(...r.value);
      pages++;
    }
    if (end) break;
    n += nums.length;
    if (delayMs) await sleep(delayMs);
  }
  return out;
}

/** A web_games listing with defaults. stats: { metric: [value, kind] } become metrics of the shared tables. */
export const row = (source, o) => ({
  developer: '', genre: '', platform: 'HTML5', thumbnail: '', play_url: '', store_url: '', released: null, updated: null, rank: 999,
  tags: [], screenshots: [], description: '', stats: {}, ...o, source,
});
