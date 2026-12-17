// Omni-search over generic genre queries: the only keyless list that still returns live ccu + votes.
import { searchCards, fromCard, attachIcons } from '../lib.js';

const QUERIES = ['simulator', 'tycoon', 'obby', 'roleplay', 'horror', 'tower defense', 'anime', 'survival', 'fighting', 'racing', 'shooter', 'adopt'];

export default {
  id: 'search', label: 'Roblox search (ccu/votes)', order: 20, timeoutMs: 60000,
  async fetch() {
    const items = new Map(), metrics = [];
    for (const g of await searchCards(QUERIES)) {
      const c = fromCard(g);
      if (!c || items.has(c.item.id)) continue;
      items.set(c.item.id, c.item);
      metrics.push(...c.metrics);
    }
    return { items: await attachIcons([...items.values()]), metrics };
  },
};
