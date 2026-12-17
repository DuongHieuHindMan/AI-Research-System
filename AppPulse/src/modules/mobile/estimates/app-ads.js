// app-ads.txt on the developer's site (0-cost): AdMob publisher ids and the ad networks an app declares.
import { runPool, UA } from '../util.js';

const KNOWN_NETWORKS = {
  'google.com': 'AdMob',
  'applovin.com': 'AppLovin',
  'unity3d.com': 'Unity Ads',
  'unity.com': 'Unity Ads',
  'ironsrc.com': 'ironSource',
  'mintegral.com': 'Mintegral',
  'vungle.com': 'Liftoff (Vungle)',
  'liftoff.io': 'Liftoff',
  'facebook.com': 'Meta',
  'molocoads.com': 'Moloco',
  'inmobi.com': 'InMobi',
  'chartboost.com': 'Chartboost',
  'fyber.com': 'DT Exchange',
  'digitalturbine.com': 'DT Exchange',
  'pangle-global.com': 'Pangle',
  'bytedance.com': 'Pangle',
  'bidmachine.io': 'BidMachine',
  'bigo.sg': 'Bigo Ads',
};

/**
 * Fetches official IAB `app-ads.txt` from a publisher's domain to extract real AdMob Publisher IDs (`pub-...`)
 * and declared ad networks.
 */
async function fetchAppAdsTxt(websiteUrl) {
  if (!websiteUrl || !websiteUrl.startsWith('http')) return null;
  let origin;
  try {
    origin = new URL(websiteUrl).origin;
  } catch {
    return null;
  }
  const hosts = [origin];
  try {
    const u = new URL(origin);
    if (u.hostname.startsWith('www.')) hosts.push(`${u.protocol}//${u.hostname.slice(4)}`);
  } catch { /* ignore */ }

  for (const base of hosts) {
    try {
      const res = await fetch(`${base}/app-ads.txt`, {
        headers: { 'user-agent': UA },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (text.trim().startsWith('<')) continue; // HTML 404 page

      const pubs = new Set();
      const networks = new Set();
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.split('#')[0].trim();
        if (!line || line.includes('=')) continue;
        const parts = line.split(',').map(s => s.trim());
        if (parts.length < 3) continue;
        const domain = parts[0].toLowerCase();
        const pubId = parts[1];
        const rel = parts[2].toUpperCase();
        if (KNOWN_NETWORKS[domain]) networks.add(KNOWN_NETWORKS[domain]);
        if (domain === 'google.com' && /^pub-\d{10,}$/i.test(pubId) && rel === 'DIRECT') {
          pubs.add(pubId.toLowerCase());
        }
      }
      if (pubs.size || networks.size) {
        return {
          domain: new URL(base).hostname,
          pubs: [...pubs].slice(0, 6),
          networks: [...networks].sort(),
        };
      }
    } catch {
      // try next
    }
  }
  return null;
}

export default {
  id: 'app-ads',
  label: 'app-ads.txt',
  order: 20,
  mode: 'batch',
  kind: 'exact', // counted from the file, not estimated
  phase: 'Đọc app-ads.txt (AdMob & Mạng quảng cáo)',

  // One request per developer site (first 45 sites), shared by every app of that site.
  async fetch(apps, progress = {}) {
    const byOrigin = new Map();
    for (const a of apps) {
      if (!a.website_url) continue;
      try {
        const origin = new URL(a.website_url).origin;
        if (!byOrigin.has(origin)) byOrigin.set(origin, []);
        byOrigin.get(origin).push(a);
      } catch { /* ignore */ }
    }
    const origins = [...byOrigin.keys()].slice(0, 45);
    progress.total = origins.length;
    progress.done = 0;
    const found = new Map();
    await runPool(origins, 6, async origin => {
      try {
        const parsed = await fetchAppAdsTxt(origin);
        if (parsed) for (const a of byOrigin.get(origin)) found.set(`${a.store}:${a.id}`, parsed);
      } catch { /* ignore */ }
      finally { progress.done++; }
    });
    return found;
  },

  columns: (parsed, a) => ({
    admob_json: parsed.pubs.length ? JSON.stringify({ pubs: parsed.pubs.map(id => ({ id, owner: a.developer })), peers: [] }) : null,
    apk_json: parsed.networks.length ? JSON.stringify({ engine: null, networks: parsed.networks }) : null,
  }),

  metrics: parsed => ({ admob_pubs: parsed.pubs.length, ad_networks: parsed.networks.length }),
};
