// Cross-platform pieces: the "Tất cả game" rows and the /api/meta counts, collected from every module.
import { platforms } from './registry.js';
import { genericCounts, genericListItems } from './generic.js';

// Every field the mobile list renders; platforms override only what they know.
const LIST_DEFAULTS = {
  listings: null, tags: [], countries: [], beta: null, released: null, updated: null,
  installs: null, installs_text: null, downloads_exact: null, downloads_lifetime: null, downloads_daily: null,
  downloads_month: null, revenue_month: null, revenue_lifetime: null, monthly: [], score: null, ratings: null,
  ratings_per_day: null, ratings_method: null, reviews: null, price: 0, offers_iap: null, iap_range: null,
  ad_supported: null, content_rating: null, free_rank: null, free_other_rank: null, free_other_category: null,
  fresh: false, freshLatest: false, hasThisMonth: false,
};

export const listItem = fields => ({ ...LIST_DEFAULTS, stores: [fields.store], ...fields });

/** Rows from every platform except `excludeId` (the caller, e.g. mobile, adds its own). */
export function collectListItems(excludeId) {
  return platforms().filter(p => p.id !== excludeId && p.inAllGames !== false)
    .flatMap(p => p.listItems ? p.listItems() : (p.sync?.save ? [] : genericListItems(p)));
}

/** Every platform's meta() merged: `fields` go into /api/meta as they are, `games` is added to the game total. */
export function collectMeta() {
  const fields = {};
  let games = 0;
  for (const p of platforms()) {
    const m = p.meta?.();
    if (!m) continue;
    Object.assign(fields, m.fields);
    games += m.games ?? 0;
  }
  return { fields, games };
}

/** { counts: {key: n}, games: n } — `games` sums only platforms that count toward the game total. */
export function collectCounts(excludeId) {
  const counts = {};
  let games = 0;
  for (const p of platforms()) {
    if (p.id === excludeId) continue;
    // Platforms on the shared games table get a count by default, once they hold any rows.
    const c = p.counts ? p.counts() : (p.sync?.save ? {} : genericCounts(p));
    Object.assign(counts, c);
    for (const k of p.gameCountKeys ?? Object.keys(c)) games += c[k] ?? 0;
  }
  return { counts, games };
}
