// Shared helpers (NOT a source: only sources/*.js are loaded). Each source calls these itself so sources stay independent.
const H = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36', origin: 'https://www.roblox.com', referer: 'https://www.roblox.com/' };

export async function getJson(url, ms = 20000) {
  const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}${new URL(url).pathname}`);
  return r.json();
}

export const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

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
