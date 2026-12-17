// Trend Radar queries over trend_terms: cross-platform coverage, momentum vs the previous days, supply vs the game catalogs.
import { db } from '../../db.js';
import { resetSupply, supplyOf } from './supply.js';
import { hasEnv, termKey } from './util.js';

const PAGE = 50;
const CANDIDATES = 120; // terms whose supply is computed for the Opportunity ranking
export const FORMULA = 'Điểm cơ hội = độ phủ × đà tăng ÷ (1 + nguồn cung). Độ phủ = số nền tảng cùng có từ khóa; đà tăng = ×3 nếu mới (chưa thấy trong 7 ngày trước), hoặc 1 + hạng tăng/15 (tối đa ×3); nguồn cung = số game/app trong kho có tên chứa từ khóa.';

// Row-array results: ~3x cheaper than objects for the thousands of rows a window holds.
const rowsOf = (sql, args) => { const st = db.prepare(sql); st.setReturnArrays(true); return st.all(...args); };
const cache = new Map(); // full query string -> { at, value }; cleared after each sync, 30 s TTL for syncs run by another process
export const clearRadarCache = () => { cache.clear(); resetSupply(); };
const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const like = s => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

export function listSources(platform, perSource = {}) {
  return platform.sources.filter(s => s.id !== 'youtube' && s.kind !== 'stream').map(s => {
    const disabled = s.needsKey && !hasEnv(...s.needsKey);
    const count = perSource[s.id] ?? 0;
    return { id: s.id, label: s.label, count, needsKey: s.needsKey ?? null, status: disabled ? 'disabled' : count ? 'ok' : 'empty' };
  });
}

export function radar(params, platform) {
  const ck = ['tab', 'geo', 'topic', 'days', 'q', 'page'].map(k => params.get(k)).join('|');
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < 30000) return hit.value;
  const value = computeRadar(params, platform);
  cache.set(ck, { at: Date.now(), value });
  return value;
}

function computeRadar(params, platform) {
  const tab = params.get('tab') || 'opportunity';
  const geo = (params.get('geo') || '').toUpperCase();
  const gameOnly = params.get('topic') === 'game';
  const days = params.get('days') === '7' ? 7 : 1;
  const q = termKey(params.get('q') || '');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const latest = db.prepare('SELECT MAX(day) AS d FROM trend_terms').get().d;
  const base = { tab, days, geo, topic: gameOnly ? 'game' : 'all', page, pageSize: PAGE, formula: FORMULA, latest };
  const allGeos = latest ? db.prepare('SELECT geo, COUNT(*) AS n FROM trend_terms WHERE day = ? GROUP BY geo ORDER BY geo').all(latest).map(r => ({ ...r })) : [];
  if (!latest) return { ...base, total: 0, rows: [], hasHistory: false, counts: { opportunity: 0, cross: 0 }, sources: listSources(platform), geos: [] };

  const filt = (extra = '') => `${geo ? ' AND geo = ?' : ''}${gameOnly ? ' AND is_game = 1' : ''}${q ? " AND term_key LIKE ? ESCAPE '\\'" : ''}${extra}`;
  const args = (...lead) => [...lead, ...(geo ? [geo] : []), ...(q ? [like(q)] : [])];
  const rows = rowsOf(`SELECT source, geo, term, term_key, rank, score_label, url, is_game, day FROM trend_terms WHERE day BETWEEN ? AND ?${filt()}`,
    args(shift(latest, 1 - days), latest)).map(([source, geo, term, term_key, rank, score_label, url, is_game, day]) => ({ source, geo, term, term_key, rank, score_label, url, is_game, day }));
  const prev = rowsOf(`SELECT source, geo, term_key, rank, day FROM trend_terms WHERE day BETWEEN ? AND ?${filt()} ORDER BY day`,
    args(shift(latest, -7), shift(latest, -1))).map(([source, geo, term_key, rank, day]) => ({ source, geo, term_key, rank, day }));
  const hasHistory = prev.length > 0;

  // previous best rank per (source, geo, term) taking the newest earlier day; keys seen at all in the previous 7 days
  const seenPrev = new Set();
  const prevRank = new Map();
  for (const r of prev) { seenPrev.add(r.term_key); prevRank.set(`${r.source}|${r.geo}|${r.term_key}`, r.rank); }

  const groups = new Map();
  const perSource = {};
  const srcSeen = new Set();
  for (const r of rows) {
    let g = groups.get(r.term_key);
    if (!g) groups.set(r.term_key, g = { key: r.term_key, term: r.term, sources: {}, geos: new Set(), is_game: 0, bestRank: 1e9, today: false, improve: 0 });
    const cur = g.sources[r.source];
    if (!cur || r.rank < cur.rank) g.sources[r.source] = { id: r.source, rank: r.rank, geo: r.geo, label: r.score_label, url: r.url, day: r.day };
    if (r.rank < g.bestRank) { g.bestRank = r.rank; g.term = r.term; }
    g.geos.add(r.geo);
    g.is_game ||= r.is_game;
    if (r.day === latest) {
      g.today = true;
      const p = prevRank.get(`${r.source}|${r.geo}|${r.term_key}`);
      if (p) g.improve = Math.max(g.improve, p - r.rank);
    }
    const k = `${r.source}|${r.geo}|${r.term_key}`;
    if (!srcSeen.has(k)) { srcSeen.add(k); perSource[r.source] = (perSource[r.source] ?? 0) + 1; }
  }
  for (const g of groups.values()) {
    g.coverage = Object.keys(g.sources).length;
    g.isNew = hasHistory && g.today && !seenPrev.has(g.key);
    g.momentum = g.isNew ? 3 : 1 + Math.min(Math.max(g.improve, 0), 30) / 15;
    g.sources = Object.values(g.sources).sort((a, b) => a.rank - b.rank);
    g.geos = [...g.geos].sort();
  }
  const all = [...groups.values()];
  const counts = { opportunity: all.length, cross: all.filter(g => g.coverage >= 2).length };
  const withSupply = g => { g.supply = supplyOf(g.key); g.opportunity = +(g.coverage * g.momentum / (1 + (g.supply ?? 0))).toFixed(3); return g; };
  const out = g => ({ key: g.key, term: g.term, coverage: g.coverage, momentum: +g.momentum.toFixed(2), isNew: g.isNew, improve: g.improve, supply: g.supply ?? null, opportunity: g.opportunity, is_game: !!g.is_game, geos: g.geos, sources: g.sources });
  const ties = (a, b) => a.bestRank - b.bestRank;

  let list;
  if (tab === 'opportunity') {
    list = all.sort((a, b) => b.coverage * b.momentum - a.coverage * a.momentum || ties(a, b)).slice(0, CANDIDATES).map(withSupply)
      .sort((a, b) => b.opportunity - a.opportunity || ties(a, b));
  } else if (tab === 'cross') {
    list = all.filter(g => g.coverage >= 2).sort((a, b) => b.coverage - a.coverage || b.momentum - a.momentum || ties(a, b));
  } else {
    // one row per (geo, term) of that source, like its own chart; best rank of the window
    const per = new Map();
    for (const r of rows) if (r.source === tab && !(per.get(`${r.geo}|${r.term_key}`)?.rank <= r.rank)) per.set(`${r.geo}|${r.term_key}`, r);
    list = [...per.values()].sort((a, b) => a.rank - b.rank || (a.term_key < b.term_key ? -1 : 1)).map(r => {
      const g = groups.get(r.term_key);
      const p = prevRank.get(`${tab}|${r.geo}|${r.term_key}`);
      const improve = r.day === latest && p ? Math.max(p - r.rank, 0) : 0;
      return { key: r.term_key, term: r.term, coverage: g.coverage, isNew: g.isNew, improve, momentum: g.isNew ? 3 : 1 + Math.min(improve, 30) / 15, is_game: r.is_game, geos: [r.geo], bestRank: r.rank, sources: [{ id: tab, rank: r.rank, geo: r.geo, label: r.score_label, url: r.url, day: r.day }] };
    });
  }
  const slice = list.slice((page - 1) * PAGE, page * PAGE).map(g => (g.opportunity === undefined ? withSupply(g) : g));
  return {
    ...base, hasHistory, total: list.length, rows: slice.map(g => {
      const o = out(g);
      if (tab !== 'opportunity' && tab !== 'cross') o.sources = o.sources.filter(s => s.id === tab);
      return o;
    }),
    counts: { ...counts, ...perSource }, sources: listSources(platform, perSource), geos: allGeos,
  };
}

export function termDetail(params) {
  const key = termKey(params.get('key') || '');
  if (!key) return { key, series: [], games: [] };
  const geo = (params.get('geo') || '').toUpperCase();
  const rows = db.prepare(`SELECT source, geo, term, rank, score_label, url, day FROM trend_terms WHERE term_key = ?${geo ? ' AND geo = ?' : ''} ORDER BY day LIMIT 3000`)
    .all(...(geo ? [key, geo] : [key]));
  const series = {};
  for (const r of rows) {
    const s = series[`${r.source}|${r.geo}`] ??= { source: r.source, geo: r.geo, url: r.url, label: r.score_label, points: [] };
    s.points.push({ day: r.day, rank: r.rank });
    s.url = r.url; s.label = r.score_label;
  }
  const term = rows.at(-1)?.term ?? params.get('key');
  const pat = like(term);
  const games = [];
  for (const sql of [
    "SELECT platform AS store, id, title, url, icon FROM games WHERE title LIKE ? ESCAPE '\\' ORDER BY title LIMIT 8",
    "SELECT store, id, title, url, icon FROM apps WHERE kind = 'game' AND title LIKE ? ESCAPE '\\' ORDER BY ratings DESC LIMIT 8",
  ]) {
    try { games.push(...db.prepare(sql).all(pat).map(r => ({ ...r }))); } catch { /* table missing */ }
  }
  return { key, term, series: Object.values(series), games, supply: supplyOf(key) };
}

// Autocomplete (long-tail ideas) is on demand only: cached one day per query+geo, never part of the sync.
const HL = { VN: 'vi', US: 'en', JP: 'ja', KR: 'ko', TW: 'zh-TW', ID: 'id', BR: 'pt', GB: 'en', CN: 'zh-CN' };
const suggestCache = new Map();
export async function suggest(params) {
  const q = (params.get('q') || '').trim().slice(0, 100);
  const geo = (params.get('geo') || '').toUpperCase();
  if (!q) return { q, google: [], youtube: [] };
  const hl = HL[geo] ?? 'en';
  const ck = `${q}|${hl}`;
  const hit = suggestCache.get(ck);
  if (hit && Date.now() - hit.at < 86400e3) return hit.value;
  const get = async ds => {
    const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox${ds ? '&ds=yt' : ''}&hl=${hl}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const arr = await r.json();
    if (!Array.isArray(arr?.[1])) throw new Error('shape');
    return arr[1].map(String);
  };
  const [g, y] = await Promise.allSettled([get(false), get(true)]);
  const value = { q, google: g.value ?? [], youtube: y.value ?? [], note: g.status === 'rejected' && y.status === 'rejected' ? 'Không lấy được gợi ý (Google Suggest không phản hồi)' : '' };
  if (!value.note) suggestCache.set(ck, { at: Date.now(), value });
  return value;
}
