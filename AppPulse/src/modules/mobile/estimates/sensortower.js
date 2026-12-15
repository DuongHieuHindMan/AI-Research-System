// Sensor Tower public overview API (0-cost): worldwide last-month downloads/revenue, top countries, publisher country.
import { UA } from '../util.js';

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

function toIsoCountry(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return COUNTRY_TO_ISO[s.toLowerCase()] ?? null;
}

/**
 * Sensor Tower public overview batch API (iOS & Android).
 * Returns worldwide last-month downloads, revenue, top countries, publisher country, and website URL.
 */
async function fetchSensorTowerBatch(store, ids) {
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

export default {
  id: 'sensortower',
  label: 'Sensor Tower',
  order: 10,
  mode: 'both',
  column: 'sensortower_json',
  task: 'metrics',
  phase: 'Lấy ước tính doanh thu/lượt tải & Top quốc gia (Sensor Tower)',
  isFresh: st => Date.now() - Date.parse(st.fetched_at || 0) < 24 * 3600_000,

  async fetch(apps) {
    const found = new Map();
    await Promise.all(['gp', 'ios'].map(async store => {
      const ids = apps.filter(a => a.store === store).map(a => a.id);
      if (!ids.length) return;
      for (const [id, st] of await fetchSensorTowerBatch(store, ids)) found.set(`${store}:${id}`, st);
    }));
    return found;
  },

  // Sync: the row writer stores a.sensortower in sensortower_json and falls back to it for icon, dates and rating.
  apply(a, st) {
    a.sensortower = st;
    if (st.revenue) a.revenue_month = st.revenue;
    if (st.downloads) a.downloads_month = st.downloads;
    if (st.publisher_country) a.publisher_country = st.publisher_country;
    if (!a.website_url && st.website_url) a.website_url = st.website_url;
  },

  // On demand: a missing figure keeps the stored one.
  columns: st => ({
    sensortower_json: JSON.stringify(st),
    ...(st.revenue != null && { revenue_month: st.revenue }),
    ...(st.downloads != null && { downloads_month: st.downloads }),
  }),

  metrics: st => ({ downloads_month: st.downloads, revenue_month: st.revenue }),
};
