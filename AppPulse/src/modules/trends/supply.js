// "Nguồn cung": how many games/apps already carry a term in their title. One in-memory index of normalized titles
// (shared games table + mobile apps), searched with indexOf over a single string; rebuilt when row counts change.
import { db } from '../../db.js';
import { termKey } from './util.js';

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
let idx = { sig: '', big: '', keys: new Set(), popular: new Set(), checked: 0 };
const memo = new Map(); // `${sig}|${termKey}` -> count (cleared when the index is rebuilt)

const one = sql => { try { return db.prepare(sql).get(); } catch { return null; } }; // table may not exist yet

function index() {
  // the signature query full-scans `games` (100k+ rows): check it at most once a minute, not once per term
  if (Date.now() - idx.checked < 60000) return idx;
  const g = one('SELECT COUNT(*) AS n, MAX(updated_at) AS m FROM games');
  const a = one("SELECT COUNT(*) AS n FROM apps WHERE kind = 'game'");
  const sig = `${g?.n ?? 0}|${g?.m ?? ''}|${a?.n ?? 0}`;
  idx.checked = Date.now();
  if (sig === idx.sig) return idx;
  const keys = new Set();
  for (const sql of ['SELECT title FROM games', "SELECT title FROM apps WHERE kind = 'game'"]) {
    try { for (const r of db.prepare(sql).iterate()) { const k = termKey(r.title); if (k) keys.add(k); } } catch { /* table missing */ }
  }
  // titles with real traction: the video matcher trusts 1-2 word names only for these
  const popular = new Set();
  for (const sql of ['SELECT title FROM steam_games WHERE copies_est >= 50000 OR review_count >= 1000 OR ccu >= 200', "SELECT title FROM apps WHERE kind = 'game' AND ratings >= 5000"]) {
    try { for (const r of db.prepare(sql).iterate()) { const k = termKey(r.title); if (k) popular.add(k); } } catch { /* table or column missing */ }
  }
  // a title that only differs by store/platform counts once
  idx = { sig, keys, popular, big: `\n${[...keys].map(k => ` ${k} `).join('\n')}\n`, checked: Date.now() };
  memo.clear();
  return idx;
}

/** Set of normalized titles of every known game/app (shared, do not mutate). */
export const catalogKeys = () => index().keys;

/** Set of normalized titles with real traction (Steam copies/reviews/CCU, mobile ratings). */
export const popularKeys = () => index().popular;

/** True when a term equals a known game title (used for is_game at save time). */
export const isKnownTitle = key => index().keys.has(key);

/** Number of distinct normalized titles containing the term; null when the term is too short to mean anything. */
export function supplyOf(key) {
  if (!key || key.length < (CJK.test(key) ? 2 : 3)) return null;
  const { big } = index();
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const needle = CJK.test(key) ? key : ` ${key} `;
  let n = 0;
  for (let at = big.indexOf(needle); at >= 0 && n < 9999; at = big.indexOf(needle, at + needle.length)) n++;
  memo.set(key, n);
  return n;
}

/** Force the next lookup to re-check the title index (called after each trends save). */
export const resetSupply = () => { idx.checked = 0; };
