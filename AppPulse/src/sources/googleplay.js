// Public Google Play Store charts, details, and search (100% free, zero external deps).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function parsePlayDate(str) {
  if (!str || typeof str !== 'string') return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-CA');
}

function extractCallbackData(html, key) {
  const re = new RegExp(`AF_initDataCallback\\(\\{key:\\s*'${key}'[\\s\\S]*?data:([\\s\\S]*?),\\s*sideChannel:`);
  const m = html.match(re);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

/**
 * Fetches Top Free or Top Grossing chart from Google Play Store public batchexecute RPC.
 * @param {{ country?: string, chart?: 'free'|'grossing', kind?: 'game'|'app', limit?: number }} opts
 */
export async function fetchGooglePlayChart({ country = 'us', chart = 'free', kind = 'game', limit = 50 } = {}) {
  const collection = chart === 'grossing' ? 'topgrossing' : 'topselling_free';
  const category = kind === 'game' ? 'GAME' : 'APPLICATION';
  const fReq = JSON.stringify([[['vyAe2', JSON.stringify([[null, [[null, [null, limit]], null, null, [113]], [2, collection, category]]]), null, 'generic']]]);

  const res = await fetch(`https://play.google.com/_/PlayStoreUi/data/batchexecute?rpcids=vyAe2&hl=en&gl=${encodeURIComponent(country)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': UA },
    body: `f.req=${encodeURIComponent(fReq)}`,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Google Play Chart HTTP ${res.status}`);
  const text = await res.text();
  const dataLine = text.split('\n').find(l => l.startsWith('[['));
  if (!dataLine) return [];
  const outer = JSON.parse(dataLine);
  const inner = JSON.parse(outer[0][2]);
  const items = inner?.[0]?.[1]?.[0]?.[28]?.[0] ?? [];
  return items.map((entry, idx) => {
    const a = entry?.[0];
    const id = a?.[0]?.[0];
    if (!id) return null;
    return {
      id: String(id),
      rank: idx + 1,
      title: a?.[3] || id,
      developer: a?.[14] || '',
      genre: a?.[5] || (kind === 'game' ? 'Game' : 'App'),
      icon: a?.[1]?.[3]?.[2] || '',
      score: a?.[4]?.[1] ? Math.round(a[4][1] * 10) / 10 : null,
      url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`,
    };
  }).filter(Boolean);
}

/**
 * Fetches full public Google Play Store detail page for one package ID.
 * Extracts exact installs, real screenshots, YouTube trailer, IAP, ads, website URL, and similar apps.
 */
export async function fetchGooglePlayDetail(id, country = 'us') {
  const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}&hl=en&gl=${encodeURIComponent(country)}`;
  const res = await fetch(url, {
    headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Google Play HTTP ${res.status}`);
  const html = await res.text();

  const ds5 = extractCallbackData(html, 'ds:5');
  const info = ds5?.[1]?.[2];
  if (!info) throw new Error('Không phân tích được trang Google Play');

  const title = info[0]?.[0] || id;
  const developer = info[68]?.[0] || '';
  const devLink = info[68]?.[1]?.[4]?.[2] || '';
  const icon = info[95]?.[0]?.[3]?.[2] || '';
  const genre = info[79]?.[0]?.[0]?.[0] || 'Other';
  const genreId = info[79]?.[0]?.[0]?.[2] || '';
  const isGame = genreId.startsWith('GAME') || Boolean(info[118]?.[0]?.[0]?.[0]?.some?.(t => String(t?.[0] ?? '').toLowerCase() === 'game'));

  const installsText = info[13]?.[0] || null;
  const installsMin = typeof info[13]?.[1] === 'number' ? info[13][1] : null;
  const installsExact = typeof info[13]?.[2] === 'number' ? info[13][2] : null;

  const score = typeof info[51]?.[0]?.[1] === 'number' ? Math.round(info[51][0][1] * 10) / 10 : null;
  const ratings = typeof info[51]?.[2]?.[1] === 'number' ? info[51][2][1] : null;
  const reviews = typeof info[51]?.[3]?.[1] === 'number' ? info[51][3][1] : null;

  const released = parsePlayDate(info[10]?.[0]);
  const updatedTs = info[145]?.[0]?.[1]?.[0];
  const updated = updatedTs ? new Date(updatedTs * 1000).toLocaleDateString('en-CA') : null;
  const version = info[140]?.[0]?.[0]?.[0] || null;

  const priceMicros = info[57]?.[0]?.[0]?.[0]?.[0]?.[1]?.[0]?.[0] ?? 0;
  const price = priceMicros ? Math.round((priceMicros / 1_000_000) * 100) / 100 : 0;
  const iapRange = info[19]?.[0] || null;
  const offersIap = Boolean(iapRange);
  const adSupported = Boolean(info[48]?.[0]);
  const contentRating = info[9]?.[0] || null;

  const websiteUrl = info[69]?.[0]?.[5]?.[2] || null;
  const description = (info[72]?.[0]?.[1] || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
  const recentChanges = (info[144]?.[1]?.[1] || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '') || null;

  const screenshots = (info[78]?.[0] ?? []).map(s => s?.[3]?.[2]).filter(Boolean).slice(0, 10);
  const video = info[100]?.[0]?.[0]?.[3]?.[2] || null;

  let dailyEst = null;
  if (installsExact && released) {
    const days = Math.max(1, Math.round((Date.now() - Date.parse(released)) / 86_400_000));
    dailyEst = Math.round(installsExact / days);
  }

  // Extract similar apps from other callbacks on the same page
  const similar = extractSimilarFromHtml(html, id);

  return {
    store: 'gp',
    id,
    kind: isGame ? 'game' : 'app',
    title,
    developer,
    developer_id: devLink || developer,
    genre,
    categories: genreId ? [genreId] : [],
    icon,
    url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`,
    bundle_id: id,
    country,
    released,
    updated,
    version,
    score,
    ratings,
    reviews,
    price,
    offers_iap: offersIap,
    iap_range: iapRange,
    ad_supported: adSupported,
    content_rating: contentRating,
    installs: installsExact ?? installsMin,
    installs_text: installsText,
    downloads_exact: installsExact,
    downloads_lifetime: installsExact ?? installsMin,
    downloads_daily: dailyEst,
    website_url: websiteUrl,
    detail: {
      screenshots,
      video,
      recentChanges,
      description,
    },
    similar,
  };
}

function extractSimilarFromHtml(html, selfId) {
  const found = [];
  const seen = new Set([selfId]);
  // Find package IDs paired with titles & icons in ds:6 / ds:7 / ds:8
  for (const key of ['ds:6', 'ds:7', 'ds:8', 'ds:9']) {
    const data = extractCallbackData(html, key);
    if (!data) continue;
    const walk = node => {
      if (!Array.isArray(node)) return;
      // Google Play card heuristic: [title, ..., [pkg, 7], ..., [..., [..., iconUrl]]]
      if (node.length >= 12 && typeof node[2] === 'string' && typeof node[12]?.[0] === 'string' && node[12][0].includes('.')) {
        const pkg = node[12][0];
        if (!seen.has(pkg) && /^[a-z][a-z0-9_]*\.[a-z0-9_.]+$/i.test(pkg)) {
          seen.add(pkg);
          const icon = node[1]?.[1]?.[0]?.[3]?.[2] || '';
          const dev = node[4]?.[0]?.[0]?.[0] || '';
          found.push({
            id: pkg,
            title: node[2],
            developer: dev,
            icon,
            url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}`,
          });
        }
      }
      for (const child of node) walk(child);
    };
    walk(data);
  }
  return found.slice(0, 12);
}

/**
 * Searches Google Play Store publicly.
 */
export async function searchGooglePlay(query, country = 'us') {
  const url = `https://play.google.com/store/search?q=${encodeURIComponent(query)}&c=apps&hl=en&gl=${encodeURIComponent(country)}`;
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Google Play Search HTTP ${res.status}`);
  const html = await res.text();
  const seen = new Set();
  const results = [];
  for (const m of html.matchAll(/\/store\/apps\/details\?id=([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/g)) {
    const pkg = m[1];
    if (seen.has(pkg) || results.length >= 12) continue;
    seen.add(pkg);
    results.push({ store: 'gp', id: pkg, title: pkg, developer: '', icon: '', url: `https://play.google.com/store/apps/details?id=${pkg}` });
  }
  // Enrich top 5 with real titles & icons in parallel
  await Promise.all(results.slice(0, 5).map(async r => {
    try {
      const d = await fetchGooglePlayDetail(r.id, country);
      Object.assign(r, { title: d.title, developer: d.developer, icon: d.icon, released: d.released });
    } catch { /* ignore */ }
  }));
  return results;
}

