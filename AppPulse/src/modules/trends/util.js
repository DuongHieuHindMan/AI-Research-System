// Shared by the trends sources: HTTP user agent and tiny XML helpers.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function tagText(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

// ---- Trend Radar helpers (shared by the term sources) ----
export const GAMING_KEYWORDS_RE = /\b(game|gaming|steam|playstation|ps5|ps4|xbox|nintendo|switch|roblox|minecraft|fortnite|valorant|league of legends|lol|genshin|honkai|pubg|free fire|lien quan|liên quân|mobile legends|gta|pokemon|pokémon|zelda|mario|elden ring|call of duty|fifa|fc 2[4-7]|esport|esports|twitch|indie|rpg|moba|fps|anime|gacha|wechat|steamdb|trailer|gameplay|arcade|puzzle|clash|brawl stars|candy crush|monopoly|subwaysurf|capybara|whiteout)\b/i;

/** Join key across platforms: lowercase, no diacritics / # / punctuation, single spaces; CJK kept. */
export function termKey(s) {
  return String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
    .replace(/[đð]/g, 'd').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function decodeHtml(s) {
  return decodeXml(String(s ?? '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))));
}

export async function getText(url, { headers = {}, timeoutMs = 15000 } = {}) {
  const r = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export async function getJson(url, opts) {
  const t = await getText(url, opts);
  try { return JSON.parse(t); } catch { throw new Error('phản hồi không phải JSON (site đổi định dạng?)'); }
}

/** "81.0K tweets" / "1.2M" / "114万" -> number (0 when absent). */
export function parseCount(s) {
  const m = String(s ?? '').replace(/,/g, '').match(/([\d.]+)\s*([KMBkmb万亿])?/);
  if (!m) return 0;
  const mult = { K: 1e3, M: 1e6, B: 1e9, 万: 1e4, 亿: 1e8 }[(m[2] || '').toUpperCase()] ?? 1;
  return Math.round(Number(m[1]) * mult) || 0;
}

/**
 * Runs fn(geo) for every geo one after another (polite) and builds the per-geo report. A failed geo is reported;
 * only when every geo failed does the source fail, so old rows stay.
 */
export async function eachGeo(label, geos, fn, gapMs = 0) {
  const items = [];
  const report = [];
  for (const g of geos) {
    try {
      const rows = await fn(g);
      items.push(...rows);
      report.push({ source: `${label} ${g.geo ?? g}`, count: rows.length, error: null });
    } catch (err) {
      report.push({ source: `${label} ${g.geo ?? g}`, count: 0, error: err.message });
    }
    if (gapMs) await sleep(gapMs);
  }
  if (!items.length && report.some(r => r.error)) throw new Error(report.find(r => r.error).error);
  return { items, report };
}

/** A key-gated source without its key is "disabled", not an error: no rows, one note line, ok in the sync log. */
export const disabledResult = (label, envNames) => ({
  items: [], disabled: `thiếu ${envNames.join(' / ')} trong .env`,
  report: [{ source: label, count: 0, error: null, note: `disabled: missing ${envNames.join(' / ')}` }],
});

export const hasEnv = (...names) => names.every(n => (process.env[n] || '').trim());
