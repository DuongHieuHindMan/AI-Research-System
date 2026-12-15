// Shared helpers (NOT a source: only sources/*.js are loaded). Each source calls these itself so sources stay independent.
const H = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36', origin: 'https://www.roblox.com', referer: 'https://www.roblox.com/' };

export async function getJson(url, ms = 20000) {
  const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}${new URL(url).pathname}`);
  return r.json();
}

export const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Third-party sites: browser-like UA, without the Roblox origin/referer above.
export async function getText(url, ms = 20000) {
  const r = await fetch(url, { headers: { 'user-agent': H['user-agent'], accept: 'text/html,application/json;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}${new URL(url).pathname}`);
  return r.text();
}

// 'Adopt Me!' and '[✏️2D TUESDAY] Adopt Me!' are the same game: drop bracketed event tags, emoji, punctuation, case.
export const normTitle = s => String(s ?? '').toLowerCase().replace(/[[(][^\])]*[\])]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

// What every source returns: items by id (a later call adds fields, a missing one never blanks an earlier one) + metric rows.
export function collector() {
  const items = new Map(), metrics = [];
  const add = (id, metric, value, kind = 'exact') => { if (value != null && Number.isFinite(Number(value))) metrics.push({ game_id: id, metric, value: Number(value), kind }); };
  return {
    add,
    item: it => items.set(it.id, { ...items.get(it.id), ...Object.fromEntries(Object.entries(it).filter(([, v]) => v != null)) }),
    band: (id, metric, range) => { if (range) { add(id, `${metric}_min`, range[0], 'band'); add(id, `${metric}_max`, range[1], 'band'); } },
    done: () => ({ items: [...items.values()], metrics }),
  };
}

// Module-owned cache of universe ids, so each is looked up once: `ref` is a Roblox place id, or '<site>:<slug>' for a
// third-party page that only reveals the game's Roblox id on its own detail page.
export const migrateIds = db => db.exec('CREATE TABLE IF NOT EXISTS roblox_ids (ref TEXT PRIMARY KEY, universe_id TEXT NOT NULL)');
export const cachedIds = db => new Map(db.prepare('SELECT ref, universe_id FROM roblox_ids').all().map(r => [r.ref, r.universe_id]));
export const cacheId = (db, ref, universeId) => db.prepare('INSERT OR REPLACE INTO roblox_ids (ref, universe_id) VALUES (?, ?)').run(String(ref), String(universeId));

/**
 * Map<placeId, universeId> for the place ids that could be resolved (third-party lists carry place ids, items are keyed
 * by universe id). Roblox allows 60 lookups a minute per IP, so one call asks about at most `max` unknown places, the
 * first in the list first; the rest are picked up by later syncs.
 */
export async function universeIds(db, placeIds, max = 40) {
  // Rows saved by earlier syncs already pair a universe id with its root place id (url).
  db.exec(`INSERT OR IGNORE INTO roblox_ids SELECT substr(url, 30), id FROM games
    WHERE platform = 'roblox' AND url LIKE 'https://www.roblox.com/games/_%' AND substr(url, 30) NOT GLOB '*[^0-9]*'`);
  const known = cachedIds(db);
  const ids = [...new Set(placeIds.map(String))];
  const todo = ids.filter(id => !known.has(id)).slice(0, max);
  let limited = false;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id; !limited && (id = todo.shift());) {
      const u = (await getJson(`https://apis.roblox.com/universes/v1/places/${id}/universe`, 10000).catch(err => { limited ||= /HTTP 429/.test(err.message); return null; }))?.universeId;
      if (u) { known.set(id, String(u)); cacheId(db, id, u); }
    }
  }));
  return new Map(ids.filter(id => known.has(id)).map(id => [id, known.get(id)]));
}

// Explore / omni-search card -> item + metrics (ccu, likes, dislikes)
export function fromCard(g) {
  const id = String(g.universeId ?? g.contentId ?? '');
  if (!id || !g.name) return null;
  const item = { id, title: g.name, url: g.rootPlaceId ? `https://www.roblox.com/games/${g.rootPlaceId}` : undefined };
  const m = (metric, value) => (value == null ? [] : [{ game_id: id, metric, value, kind: 'exact' }]);
  return { item, metrics: [...m('ccu', g.playerCount), ...m('likes', g.totalUpVotes), ...m('dislikes', g.totalDownVotes)] };
}

// Explore chart sort -> cards in rank order. Roblox currently answers 200 with no `games` for anonymous callers.
export async function sortCards(sortId) {
  const o = await getJson(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${crypto.randomUUID()}&sortId=${sortId}`);
  return o.games ?? [];
}

export async function searchCards(queries) {
  const out = [];
  for (const q of queries) {
    if (out.length) await new Promise(r => setTimeout(r, 1500)); // omni-search answers 429 when hammered
    let o;
    try { o = await getJson(`https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(q)}&sessionId=${crypto.randomUUID()}`); } catch (e) { if (out.length) break; throw e; } // keep what we got
    for (const grp of o.searchResults ?? []) if (grp.contentGroupType === 'Game') out.push(...grp.contents);
  }
  return out;
}

// Batch-fetches 150x150 game icons; best-effort so a thumbnail failure never drops games.
export async function attachIcons(items) {
  const byId = new Map(items.filter(i => i?.id && !i.icon).map(i => [String(i.id), i]));
  for (const part of chunk([...byId.keys()], 50)) {
    const res = await getJson(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${part.join(',')}&size=150x150&format=Png`).catch(() => null);
    for (const t of res?.data ?? []) {
      if (t.imageUrl && byId.has(String(t.targetId))) byId.get(String(t.targetId)).icon = t.imageUrl;
    }
  }
  return items;
}