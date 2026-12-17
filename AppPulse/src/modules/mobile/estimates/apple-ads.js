// Apple Ad Repository public API (0-cost): App Store ads an app ran in the EU over the last 90 days.
import { UA } from '../util.js';

/**
 * Apple Ad Repository public API (EU App Store ads in last 90 days).
 */
async function fetchAppleAds(adamId, title) {
  const countries = ['DE', 'FR', 'IT', 'ES', 'NL', 'PL'];
  const foundAds = [];
  const byCountry = new Map();
  const byFormat = new Map();

  // Query top EU markets gently (stops on 429)
  for (const cc of countries.slice(0, 3)) {
    const url = `https://adrepository.apple.com/api/v1/ad-repository-ads?ql=${encodeURIComponent(`countryOrRegion==${cc}`)}&offset=0&limit=50`;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'application/json', referer: 'https://adrepository.apple.com/' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 429) break;
      if (!res.ok) continue;
      const json = await res.json();
      const targetId = Number(adamId);
      const targetTitle = (title || '').toLowerCase();
      for (const ad of json?.data ?? []) {
        if (ad.appId === targetId || (targetTitle && (ad.appName || '').toLowerCase() === targetTitle)) {
          byCountry.set(cc, (byCountry.get(cc) ?? 0) + 1);
          const placement = (ad.placement || 'Search results').replace(/^APPSTORE_/, '').replace(/_/g, ' ');
          byFormat.set(placement, (byFormat.get(placement) ?? 0) + 1);
          foundAds.push({
            image: ad.assetUrl || null,
            video: ad.videoUrl || null,
            first: (ad.firstImpressionDate || '').slice(0, 10),
            last: (ad.lastImpressionDate || '').slice(0, 10),
            placement,
            countries: [cc],
          });
        }
      }
    } catch {
      break;
    }
  }

  if (!foundAds.length) return { found: false, stale: false };
  return {
    found: true,
    stale: false,
    total: foundAds.length,
    sampled: foundAds.length,
    window: { to: new Date().toLocaleDateString('en-CA') },
    first: foundAds.map(a => a.first).filter(Boolean).sort()[0] || null,
    last: foundAds.map(a => a.last).filter(Boolean).sort().at(-1) || null,
    countries: [...byCountry.entries()].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n),
    formats: [...byFormat.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
    ads: foundAds.slice(0, 8),
  };
}

export default {
  id: 'apple-ads',
  label: 'Apple Ad Repository',
  order: 40,
  mode: 'on-demand',
  stores: ['ios'],
  unsupported: { found: false },
  column: 'apple_ads_json',
  isFresh: ads => !ads.stale,

  async fetch(apps) {
    const found = new Map();
    for (const a of apps) found.set(`${a.store}:${a.id}`, await fetchAppleAds(a.id, a.title));
    return found;
  },

  metrics: ads => (ads.found ? { ads_total: ads.total } : {}),
};
