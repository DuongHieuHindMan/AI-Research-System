// AppMagic public search (0-cost): tag taxonomy (meta, genre chain, other tags) of one app.
import { UA } from '../util.js';

/**
 * AppMagic public search / tag taxonomy helper (extracts meta, genre chain, and other tags).
 */
async function fetchAppMagicInfo(store, id, title) {
  const nowIso = new Date().toISOString();
  try {
    const q = title || id;
    const url = `https://appmagic.rocks/api/v2/search?text=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { 'user-agent': UA, accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const apps = data?.applications ?? [];
    const targetName = (title || '').toLowerCase().trim();
    const hit = apps.find(a => (a.name || '').toLowerCase().trim() === targetName) || apps[0];
    if (!hit) return null;

    const tagsRaw = hit.tags ?? [];
    const byId = new Map(tagsRaw.map(t => [t.id, t]));
    const meta = [];
    const genres = [];
    const other = [];

    for (const tg of tagsRaw) {
      if (tg.type === 'domain' && tg.name !== 'Games' && tg.name !== 'Apps') meta.push(tg.name);
      else if (tg.type === 'meta' || tg.type === 'setting') meta.push(tg.name);
      else if (tg.type === 'genres' || tg.type === 'games' || tg.type === 'apps') {
        const parent = tg.parent_ids?.[0] ? byId.get(tg.parent_ids[0]) : null;
        if (parent) genres.push([parent.name, tg.name]);
        else genres.push([tg.name]);
      } else if (tg.type === 'art' || tg.type === 'features') {
        other.push(tg.name);
      }
    }
    return {
      fetched_at: nowIso,
      revenue: null,
      downloads: null,
      first_ad: null,
      tags: {
        meta: [...new Set(meta)].slice(0, 3),
        genres: genres.slice(0, 3),
        other: [...new Set(other)].slice(0, 6),
      },
    };
  } catch {
    return null;
  }
}

export default {
  id: 'appmagic',
  label: 'AppMagic',
  order: 30,
  mode: 'on-demand',
  column: 'appmagic_json',
  isFresh: am => Date.now() - Date.parse(am.fetched_at || 0) < 7 * 24 * 3600_000,

  async fetch(apps) {
    const found = new Map();
    for (const a of apps) {
      const am = await fetchAppMagicInfo(a.store, a.id, a.title);
      if (am) found.set(`${a.store}:${a.id}`, am);
    }
    return found;
  },

  metrics: am => ({ downloads_month: am.downloads, revenue_month: am.revenue }),
};
