// Public Sensor Tower, AppMagic, Apple Ad Repository, and app-ads.txt connectors (0-cost).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COUNTRY_TO_ISO = {
  'united states': 'US', 'usa': 'US', 'united kingdom': 'GB', 'uk': 'GB', 'sweden': 'SE', 'china': 'CN',
  'singapore': 'SG', 'turkey': 'TR', 'türkiye': 'TR', 'vietnam': 'VN', 'viet nam': 'VN', 'japan': 'JP',
  'south korea': 'KR', 'korea': 'KR', 'germany': 'DE', 'france': 'FR', 'canada': 'CA', 'australia': 'AU',
  'brazil': 'BR', 'india': 'IN', 'indonesia': 'ID', 'thailand': 'TH', 'mexico': 'MX', 'philippines': 'PH',
  'taiwan': 'TW', 'russia': 'RU', 'spain': 'ES', 'italy': 'IT', 'netherlands': 'NL', 'hong kong': 'HK',
  'israel': 'IL', 'finland': 'FI', 'ireland': 'IE', 'cyprus': 'CY', 'poland': 'PL', 'switzerland': 'CH',
  'denmark': 'DK', 'norway': 'NO', 'belgium': 'BE', 'austria': 'AT', 'ukraine': 'UA', 'belarus': 'BY',
  'united arab emirates': 'AE', 'uae': 'AE', 'saudi arabia': 'SA', 'malaysia': 'MY', 'new zealand': 'NZ',
};

export function toIsoCountry(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return COUNTRY_TO_ISO[s.toLowerCase()] ?? null;
}

/**
 * Sensor Tower public overview batch API (iOS & Android).
 * Returns worldwide last-month downloads, revenue, top countries, publisher country, and website URL.
 */
export async function fetchSensorTowerBatch(store, ids) {
  const os = store === 'gp' ? 'android' : 'ios';
  const unique = [...new Set(ids.map(String).filter(Boolean))];
  const out = new Map();
  const nowIso = new Date().toISOString();

  for (let i = 0; i < unique.length; i += 25) {
    const chunk = unique.slice(i, i + 25);
    const url = `https://app.sensortower.com/api/${os}/apps?app_ids=${encodeURIComponent(chunk.join(','))}`;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      for (const a of json?.apps ?? []) {
        const id = String(a.app_id);
        const dl = a.humanized_worldwide_last_month_downloads?.downloads ?? null;
        const rev = a.humanized_worldwide_last_month_revenue?.revenue ?? null;
        out.set(id, {
          fetched_at: nowIso,
          unified_app_id: a.unified_app_id || null,
          name: a.name || a.humanized_name || null,
          publisher_name: a.publisher_name || null,
          bundle_id: a.bundle_id || null,
          url: a.url || null,
          revenue: typeof rev === 'number' ? rev : null,
          downloads: typeof dl === 'number' ? dl : null,
          top_countries: Array.isArray(a.top_countries) ? a.top_countries.slice(0, 6) : [],
          publisher_country: toIsoCountry(a.publisher_country),
          website_url: a.website_url || a.support_url || null,
          icon_url: a.icon_url || null,
          release_date: a.release_date ? a.release_date.slice(0, 10) : null,
          updated_date: a.updated_date ? a.updated_date.slice(0, 10) : null,
          rating: typeof a.rating === 'number' ? Math.round(a.rating * 10) / 10 : null,
          rating_count: a.global_rating_count ?? a.rating_count ?? null,
        });
      }
    } catch {
      // keep partial results
    }
  }
  return out;
}

/**
 * AppMagic public search / tag taxonomy helper (extracts meta, genre chain, and other tags).
 */
export async function fetchAppMagicInfo(store, id, title) {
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

/**
 * Apple Ad Repository public API (EU App Store ads in last 90 days).
 */
export async function fetchAppleAds(adamId, title) {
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
export async function fetchAppAdsTxt(websiteUrl) {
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

