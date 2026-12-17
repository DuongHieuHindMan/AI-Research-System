// Helpers shared by the Steam source and the live detail fallback (free APIs, no key).
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parseOwnersMid(str) {
  if (!str) return 0;
  const nums = String(str).replace(/,/g, '').match(/\d+/g)?.map(Number) ?? [];
  if (nums.length >= 2) return Math.round((nums[0] + nums[1]) / 2);
  return nums[0] ?? 0;
}

export function reviewSummaryFromCounts(pos, neg) {
  const total = (pos || 0) + (neg || 0);
  if (!total) return { summary: 'No Reviews', tone: 'mixed' };
  const ratio = pos / total;
  if (ratio >= 0.95 && total >= 500) return { summary: 'Overwhelmingly Positive', tone: 'positive' };
  if (ratio >= 0.80 && total >= 50) return { summary: 'Very Positive', tone: 'positive' };
  if (ratio >= 0.70) return { summary: 'Mostly Positive', tone: 'positive' };
  if (ratio >= 0.40) return { summary: 'Mixed', tone: 'mixed' };
  return { summary: 'Mostly Negative', tone: 'negative' };
}

export async function fetchJsonSafe(url, timeoutMs = 15000) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function fetchSteamDetail(appid) {
  const d = await fetchJsonSafe(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appid)}`, 10000);
  if (!d?.name) return null;
  const tags = d.tags && typeof d.tags === 'object'
    ? Object.entries(d.tags).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k)
    : [];
  return { tags, genre: d.genre || '', languages: d.languages || '' };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Steam capsule / header images by appid (static CDN, no key). */
export const steamImg = (id, file = 'header.jpg') => `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/${file}`;

/** Knob from env: a positive integer, or `all` / unset = the whole list (Infinity). */
export const knob = (name, fallback = Infinity) => {
  const v = process.env[name];
  if (v == null || v === '') return fallback;
  return /^all$/i.test(v) ? Infinity : (Number(v) > 0 ? Math.floor(Number(v)) : fallback);
};

/** '1,000,000 .. 2,000,000' -> [1000000, 2000000]; null when it is not a two-ended range. */
export function parseOwnersBand(str) {
  const nums = String(str ?? '').replace(/,/g, '').match(/\d+/g)?.map(Number) ?? [];
  return nums.length === 2 && nums[0] <= nums[1] ? nums : null;
}

/** 'Dec 15, 2026' -> '2026-12-15'; null for 'Coming soon', 'Q1 2027' or anything not a full date. */
export function parseStoreDate(str) {
  const s = String(str ?? '').trim();
  if (!/^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}$/.test(s)) return null;
  const ms = Date.parse(`${s} UTC`);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

/** Store review label -> the tone the UI colours by. */
export const toneOf = label => (/negative/i.test(label) ? 'negative' : /mixed|no user|no reviews/i.test(label) ? 'mixed' : 'positive');

/**
 * JSON of a URL. A network error, timeout, HTTP 429 and 5xx are retried (retryWait, 2x, 3x... = 2 s, 4 s by default); any other non-2xx, or a body that is
 * not JSON (SteamSpy answers 200 "Connection failed: Too many connections"), throws with host and path. err.status is set.
 */
export async function getJson(url, { ms = 20000, tries = 3, headers = {}, retryWait = 2000 } = {}) {
  for (let n = 1; ; n++) {
    let err;
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', ...headers }, signal: AbortSignal.timeout(ms) });
      const u = new URL(url), where = `${u.host}${u.pathname}`;
      if (r.ok) {
        const text = await r.text();
        try { return JSON.parse(text); } catch { err = new Error(`${where}: không phải JSON (${text.slice(0, 60).trim()})`); }
      } else { err = new Error(`HTTP ${r.status} ${where}`); err.status = r.status; err.retry = r.status === 429 || r.status >= 500; }
    } catch (e) { err = e; err.retry = true; }
    if (!err.retry || n >= tries) throw err;
    await sleep(retryWait * n);
  }
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'", trade: '™', reg: '®' };
/** HTML text with the common entities decoded (store titles and tooltips arrive escaped). */
export const decode = s => String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
