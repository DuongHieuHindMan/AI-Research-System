// MomoRank rankings (supplement: fills lists Gravity did not deliver). Items are flat chart rows like gravity's.
import { MOMO_LISTS, chartHeaders } from '../util.js';

function extractNextRscItems(html) {
  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)]
    .map(m => {
      try { return JSON.parse(`"${m[1]}"`); } catch { return ''; }
    })
    .join('');

  const idx = chunks.indexOf('"items":[{');
  if (idx < 0) return [];
  const start = chunks.indexOf('[', idx);
  if (start < 0) return [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = start;
  for (let i = start; i < chunks.length; i++) {
    const ch = chunks[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  try {
    const arr = JSON.parse(chunks.slice(start, end));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function fetchList(src) {
  const res = await fetch(src.url, { headers: chartHeaders, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`MomoRank HTTP ${res.status}`);
  const found = extractNextRscItems(await res.text());
  const items = [];
  for (const it of found) {
    const name = String(it?.name || '').trim();
    if (!name) continue;
    items.push({
      src: 'momorank',
      platform: src.platform,
      list: src.list,
      id: String(it.appId || `${src.platform}_${it.gameId || it.rank}`).replace(/^dy:/, ''),
      name,
      publisher: it.publisher || null,
      description: it.description || null,
      category: it.category || null,
      icon: it.iconUrl || '',
      rank: Number(it.rank),
      change: typeof it.rankChange === 'number' ? it.rankChange
        : (typeof it.previousRank === 'number' && typeof it.rank === 'number' ? it.previousRank - it.rank : null),
      fresh: Boolean(it.isNew),
    });
  }
  return { items, rows: found.length };
}

export default {
  id: 'momorank',
  label: 'MomoRank',
  order: 20,
  // One broken list is skipped (supplementary); the source fails only when all of them do.
  async fetch() {
    const out = await Promise.all(MOMO_LISTS.map(src => fetchList(src).then(r => ({ ...r, src }), error => ({ error }))));
    if (out.every(o => o.error)) throw out[0].error;
    const ok = out.filter(o => !o.error);
    return { items: ok.flatMap(o => o.items), metrics: [], report: ok.map(o => ({ platform: o.src.platform, list: o.src.list, rows: o.rows })) };
  },
};
