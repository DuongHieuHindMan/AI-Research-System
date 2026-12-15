// Games API: visits/playing/favorites/created/genre/creator + votes + icons. Gets its own universe ids (charts, else search).
import { getJson, chunk, sortCards, searchCards } from '../lib.js';

const MAX_IDS = 60;
const isPlaceholder = g => !g.id || g.name === '[TITLE UNAVAILABLE]' || String(g.created).startsWith('0001');

export default {
  id: 'details', label: 'Roblox Games API (visits, favorites, votes)', order: 30, timeoutMs: 60000,
  async fetch() {
    let cards = [...await sortCards('top-earning').catch(() => []), ...await sortCards('top-playing-now').catch(() => [])];
    if (!cards.length) cards = await searchCards(['simulator', 'tycoon', 'obby']);
    const ids = [...new Set(cards.map(c => String(c.universeId ?? c.contentId)))].slice(0, MAX_IDS);
    if (!ids.length) throw new Error('không lấy được universe id');
    const items = new Map(), metrics = [];
    const add = (id, metric, value, kind = 'exact') => value != null && metrics.push({ game_id: id, metric, value, kind });
    let placeholders = 0;
    for (const part of chunk(ids, 50)) {
      const list = (await getJson(`https://games.roblox.com/v1/games?universeIds=${part.join(',')}`)).data ?? [];
      for (const g of list) {
        if (isPlaceholder(g)) { placeholders++; continue; } // API returns zeros/placeholders for anonymous callers: never store them
        const id = String(g.id);
        items.set(id, { id, title: g.name, developer: g.creator?.name, genre: g.genre, released: g.created?.slice(0, 10), url: `https://www.roblox.com/games/${g.rootPlaceId}` });
        add(id, 'visits', g.visits); add(id, 'ccu', g.playing); add(id, 'favorites', g.favoritedCount);
      }
    }
    for (const part of chunk(ids, 50)) {
      for (const v of (await getJson(`https://games.roblox.com/v1/games/votes?universeIds=${part.join(',')}`).catch(() => ({}))).data ?? []) {
        add(String(v.id), 'likes', v.upVotes); add(String(v.id), 'dislikes', v.downVotes);
        if (!items.has(String(v.id))) items.set(String(v.id), { id: String(v.id), title: null });
      }
    }
    const favs = await Promise.all(ids.slice(0, 30).map(id => getJson(`https://games.roblox.com/v1/games/${id}/favorites/count`).then(o => [id, o.favoritesCount]).catch(() => null)));
    for (const f of favs) if (f) add(f[0], 'favorites', f[1]);
    for (const part of chunk(ids, 50)) {
      for (const t of (await getJson(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${part.join(',')}&size=150x150&format=Png`).catch(() => ({}))).data ?? []) {
        if (t.imageUrl) items.set(String(t.targetId), { ...(items.get(String(t.targetId)) ?? { id: String(t.targetId), title: null }), icon: t.imageUrl });
      }
    }
    if (placeholders) console.warn(`[roblox/details] ${placeholders} placeholder rows skipped`);
    if (placeholders && ![...items.values()].some(i => i.title)) throw new Error(`Games API chỉ trả placeholder (${placeholders}/${ids.length}), bỏ qua`);
    return { items: [...items.values()].filter(i => i.title), metrics: metrics.filter(m => items.get(m.game_id)?.title) };
  },
};
