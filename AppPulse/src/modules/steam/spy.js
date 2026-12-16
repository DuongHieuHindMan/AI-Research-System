// SteamSpy answer reader shared by steamspy.js (top lists) and steamspy-all.js (catalog pages).
// An app object: { appid, name, developer, publisher, positive, negative, owners: '1,000,000 .. 2,000,000', average_forever,
// median_forever (minutes), price (cents, string), ccu (yesterday's peak players) }.
import { parseOwnersBand, reviewSummaryFromCounts } from './util.js';

/**
 * { appid: {...} } -> { items, metrics, ids }; `ids` keeps the answer's order. Throws on a body that is not an app map: SteamSpy
 * answers HTTP 200 with a text error under load, and an empty `{}` is how it reports a list it no longer serves.
 */
export function parseSpy(json, sourceId) {
  const apps = json && typeof json === 'object' && !Array.isArray(json) ? Object.values(json) : null;
  if (!apps) throw new Error('SteamSpy: câu trả lời không phải danh sách app');
  if (apps.length && !apps.some(a => a?.appid && a.name !== undefined)) throw new Error('SteamSpy: app thiếu appid/name (cấu trúc đổi?)');
  const items = [], metrics = [], ids = [];
  for (const g of apps) {
    if (!g?.appid || !g.name) continue; // SteamSpy keeps unnamed ids in the catalog
    const id = String(g.appid), band = parseOwnersBand(g.owners), price = g.price == null || g.price === '' ? null : Number(g.price) / 100;
    const pos = Number(g.positive) || 0, neg = Number(g.negative) || 0, ccu = Number(g.ccu) || 0;
    const { summary, tone } = reviewSummaryFromCounts(pos, neg);
    ids.push(id);
    items.push({
      id, title: g.name, developer: g.developer || null, publisher: g.publisher || null,
      price, review_summary: summary, review_tone: tone, review_count: pos + neg, positive: pos, negative: neg,
      ccu: ccu || null, owners_est: band ? Math.round((band[0] + band[1]) / 2) : null, playtime_avg: Number(g.average_forever) || null,
      links: { [sourceId]: `https://steamspy.com/app/${id}` },
    });
    const add = (metric, value, kind = 'exact') => { if (value != null && Number.isFinite(Number(value))) metrics.push({ game_id: id, metric, value: Number(value), kind }); };
    if (ccu) add('ccu_peak', ccu);
    if (band) { add('owners_min', band[0], 'band'); add('owners_max', band[1], 'band'); }
    add('reviews_positive', pos); add('reviews_negative', neg); add('price', price);
    add('playtime_avg', Number(g.average_forever) || null, 'estimate'); add('playtime_median', Number(g.median_forever) || null, 'estimate');
  }
  return { items, metrics, ids };
}

// Metrics that rarely change: sources writing thousands of apps store them only when the value differs from the stored one.
export const SLOW = ['owners_min', 'owners_max', 'reviews_positive', 'reviews_negative', 'price', 'playtime_avg', 'playtime_median'];
