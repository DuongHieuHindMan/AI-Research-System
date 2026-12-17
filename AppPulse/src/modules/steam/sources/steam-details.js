// Backfill for apps no other source described: the store API's GetItems (browse.js) gives release date, developer, tags and the
// review summary 100 apps per request. Incremental by data, not by cursor: each sync takes the APPPULSE_STEAM_DETAILS_PER_SYNC
// (default 10000 = 100 requests) most-played apps whose details_at is empty, highest CCU / owners first, and stamps details_at
// (delisted apps too, so they are not asked again). Stops at the first batch that fails (HTTP 403/429 included; the apps already read stay); fails when no
// batch could be read. /appreviews/<id>?json=1 now redirects to the store front page, so review counts come from GetItems.
import { BATCH, fetchBrowse, fetchTagNames } from '../browse.js';
import { knob, sleep } from '../util.js';

const PER_SYNC = knob('APPPULSE_STEAM_DETAILS_PER_SYNC', 10000);
const PAUSE_MS = knob('APPPULSE_STEAM_DETAILS_PAUSE_MS', 300);

/** Browse items -> { items, metrics } (the review numbers as exact metrics; the rest is stored on the row). */
export function build({ items, missing }, now = new Date().toISOString()) {
  const metrics = [];
  for (const it of items) {
    if (it.review_count) metrics.push({ game_id: it.id, metric: 'reviews_total', value: it.review_count, kind: 'exact' }, { game_id: it.id, metric: 'reviews_pct_positive', value: it.pct_positive, kind: 'exact' });
  }
  return { items: [...items.map(({ pct_positive, ...it }) => ({ ...it, links: { 'steam-details': `https://store.steampowered.com/app/${it.id}` } })), ...missing.map(id => ({ id, details_at: now }))], metrics };
}

export default {
  id: 'steam-details', label: 'Steam Store API (chi tiết game)', order: 50, bulk: true, timeoutMs: 600000, sparse: ['reviews_total', 'reviews_pct_positive'],
  async fetch({ db }) {
    const limit = Number.isFinite(PER_SYNC) ? PER_SYNC : 1e9;
    const ids = db.prepare('SELECT id FROM steam_games WHERE details_at IS NULL ORDER BY ccu DESC, owners_est DESC, review_count DESC, id LIMIT ?').all(limit).map(r => r.id);
    if (!ids.length) return { items: [], metrics: [] };
    const tagNames = await fetchTagNames(), got = { items: [], missing: [] };
    let lastError;
    for (let i = 0; i < ids.length; i += BATCH) {
      if (i) await sleep(PAUSE_MS);
      try {
        const out = await fetchBrowse(ids.slice(i, i + BATCH), tagNames);
        got.items.push(...out.items); got.missing.push(...out.missing);
      } catch (err) { lastError = err; break; } // 403/429 or a dead batch: keep what was read, go on next sync
    }
    if (lastError && !got.items.length && !got.missing.length) throw lastError;
    return build(got);
  },
};
