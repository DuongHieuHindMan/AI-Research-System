// Shared by the ads sources and the module: creative types, publisher candidates read from our own tables, polite HTTP.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Creative types in tab order. Only the first four always show a tab; the others appear once a source has rows of that type.
export const TYPES = [
  { id: 'video', label: 'Video' },
  { id: 'image', label: 'Hình ảnh' },
  { id: 'playable', label: 'Playable' },
  { id: 'text', label: 'Văn bản/Text' },
  { id: 'html', label: 'HTML5 / rich media' },
  { id: 'gif', label: 'GIF' },
  { id: 'carousel', label: 'Carousel / nhóm ảnh' },
  { id: 'unknown', label: 'Chưa phân loại' },
];
export const TYPE_IDS = TYPES.map(t => t.id);

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const hasEnv = (...names) => names.every(n => (process.env[n] || '').trim());
export const intEnv = (name, dflt) => { const n = Number.parseInt(process.env[name] ?? '', 10); return Number.isFinite(n) && n > 0 ? n : dflt; };

/** A key-gated source without its key is "disabled", not an error: no rows, one note line, ok in the sync log. */
export const disabledResult = (label, envNames) => ({
  items: [], disabled: `thiếu ${envNames.join(' / ')} trong .env`,
  report: [{ source: label, count: 0, error: null, note: `disabled: missing ${envNames.join(' / ')}` }],
});

/** Unix seconds / ms / ISO string -> 'YYYY-MM-DD' (UTC, as feed timestamps are), null when unreadable. */
export function dayOf(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  const d = Number.isFinite(n) ? new Date(n < 1e11 ? n * 1000 : n) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export const daysBetween = (a, b) => (a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400e3)) : null);

const CORP = new Set(['inc', 'llc', 'ltd', 'limited', 'co', 'corp', 'corporation', 'gmbh', 'oy', 'ab', 'as', 'pte', 'pty', 'sa', 'srl', 'bv', 'kk', 'sas', 'company', 'holding', 'holdings', 'plc', 'sl', 'sp', 'zoo', 'ou', 'ag', 'nv', 'oyj']);
/** Name key for matching a publisher to an advertiser account: no diacritics, punctuation or legal suffixes. */
export function nameKey(s) {
  const words = String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
  while (words.length > 1 && CORP.has(words.at(-1))) words.pop();
  return words.join(' ');
}

/**
 * Game publishers already in our own tables (mobile games, Steam, console, web), most games first, as [{ name, key, games }].
 * Reads each table separately so a missing one (module not migrated) only drops its share.
 */
export function publishers(db) {
  const by = new Map();
  for (const [sql, col] of [
    ["SELECT developer AS n, COUNT(*) AS c FROM apps WHERE kind = 'game' GROUP BY developer", 'developer'],
    ['SELECT developer AS n, COUNT(*) AS c FROM steam_games GROUP BY developer', 'developer'],
    ['SELECT publisher AS n, COUNT(*) AS c FROM console_games GROUP BY publisher', 'publisher'],
    ['SELECT developer AS n, COUNT(*) AS c FROM web_games GROUP BY developer', 'developer'],
  ]) {
    let rows = [];
    try { rows = db.prepare(sql).all(); } catch { continue; }
    for (const r of rows) {
      const key = nameKey(r.n);
      if (key.length < 3) continue;
      const cur = by.get(key) ?? { name: String(r.n).trim(), key, games: 0 };
      cur.games += r.c;
      by.set(key, cur);
    }
  }
  return [...by.values()].sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
}

export async function postForm(url, body, { headers = {}, timeoutMs = 20000 } = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'user-agent': UA, ...headers }, body, signal: AbortSignal.timeout(timeoutMs) });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status, body: text.slice(0, 300) });
  try { return JSON.parse(text); } catch { throw new Error('phản hồi không phải JSON (site đổi định dạng?)'); }
}

export async function getJson(url, { headers = {}, timeoutMs = 20000 } = {}) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* handled below */ }
  if (!r.ok) throw Object.assign(new Error(json?.error?.message ? `HTTP ${r.status}: ${json.error.message}` : `HTTP ${r.status}`), { status: r.status });
  if (json == null) throw new Error('phản hồi không phải JSON (site đổi định dạng?)');
  return json;
}
