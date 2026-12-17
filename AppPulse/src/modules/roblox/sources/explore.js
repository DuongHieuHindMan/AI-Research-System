// Explore charts: rank in each sort + ccu/votes from the card.
import { sortCards, fromCard, attachIcons } from '../lib.js';

const SORTS = { 'top-earning': 'rank_top_earning', 'top-playing-now': 'rank_top_playing_now', 'top-trending': 'rank_top_trending', 'up-and-coming': 'rank_up_and_coming' };

export default {
  id: 'explore', label: 'Roblox Explore charts', order: 10, timeoutMs: 60000,
  async fetch() {
    const items = new Map(), metrics = [];
    for (const [sortId, metric] of Object.entries(SORTS)) {
      (await sortCards(sortId).catch(() => [])).forEach((g, i) => {
        const c = fromCard(g);
        if (!c) return;
        items.set(c.item.id, c.item);
        metrics.push(...c.metrics, { game_id: c.item.id, metric, value: i + 1, kind: 'rank' });
      });
    }
    if (!items.size) throw new Error('Explore API trả 200 nhưng không có games (cần đăng nhập?)');
    return { items: await attachIcons([...items.values()]), metrics };
  },
};
