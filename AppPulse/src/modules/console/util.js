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
