// Official Apple App Store RSS Charts + iTunes Lookup & Search API (100% free, official).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchJson(url, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Apple HTTP ${res.status}`);
  return res.json();
}

/**
 * Fetches Top Free or Top Grossing chart IDs for a country & kind ('game' | 'app').
 * @returns {Promise<{ id: string, rank: number, title: string, developer: string, icon: string, genre: string, url: string }[]>}
 */
export async function fetchAppStoreChart({ country = 'us', chart = 'topfree', kind = 'game', limit = 50 } = {}) {
  const feedName = chart === 'grossing' ? 'topgrossingapplications' : 'topfreeapplications';
  const genrePart = kind === 'game' ? '/genre=6014' : '';
  const url = `https://itunes.apple.com/${encodeURIComponent(country)}/rss/${feedName}/limit=${limit}${genrePart}/json`;
  const data = await fetchJson(url);
  const entries = data?.feed?.entry ?? [];
  return entries.map((e, idx) => {
    const id = e?.id?.attributes?.['im:id'] || '';
    const images = e?.['im:image'] ?? [];
    const icon = images.at(-1)?.label || '';
    const link = Array.isArray(e?.link) ? e.link[0]?.attributes?.href : e?.link?.attributes?.href;
    return {
      id: String(id),
      rank: idx + 1,
      title: e?.['im:name']?.label || '',
      developer: e?.['im:artist']?.label || '',
      icon,
      genre: e?.category?.attributes?.label || (kind === 'game' ? 'Games' : 'Apps'),
      url: link || `https://apps.apple.com/${country}/app/id${id}`,
      released: (e?.['im:releaseDate']?.label || '').slice(0, 10) || null,
    };
  }).filter(x => x.id);
}

/**
 * Batch iTunes Lookup API (up to 50 IDs per request) for full official metadata & real screenshots.
 */
export async function lookupAppStoreBatch(ids, country = 'us') {
  const unique = [...new Set(ids.map(String).filter(Boolean))];
  const results = new Map();
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(chunk.join(','))}&country=${encodeURIComponent(country)}`;
    try {
      const data = await fetchJson(url);
      for (const item of data?.results ?? []) {
        if (item.trackId) results.set(String(item.trackId), normalizeItunesItem(item, country));
      }
    } catch {
      // keep partial results
    }
  }
  return results;
}

export function normalizeItunesItem(item, country = 'us') {
  const released = (item.releaseDate || '').slice(0, 10) || null;
  const updated = (item.currentVersionReleaseDate || '').slice(0, 10) || null;
  const isGame = item.primaryGenreId === 6014 || (item.genres ?? []).includes('Games');
  const subGenre = (item.genres ?? []).find(g => g !== 'Games') || item.primaryGenreName || 'Other';
  const screenshots = [...(item.screenshotUrls ?? []), ...(item.ipadScreenshotUrls ?? [])].slice(0, 10);
  const ratings = item.userRatingCount ?? null;
  let rpd = null;
  if (ratings && released) {
    const days = Math.max(1, Math.round((Date.now() - Date.parse(released)) / 86_400_000));
    rpd = Math.round((ratings / days) * 10) / 10;
  }
  return {
    store: 'ios',
    id: String(item.trackId),
    kind: isGame ? 'game' : 'app',
    title: item.trackName || '',
    developer: item.artistName || '',
    developer_id: item.artistId ? String(item.artistId) : null,
    genre: subGenre,
    categories: item.genres ?? [],
    icon: item.artworkUrl512 || item.artworkUrl100 || item.artworkUrl60 || '',
    url: item.trackViewUrl || `https://apps.apple.com/${country}/app/id${item.trackId}`,
    bundle_id: item.bundleId || String(item.trackId),
    country,
    released,
    updated,
    version: item.version || null,
    score: item.averageUserRating ? Math.round(item.averageUserRating * 10) / 10 : null,
    ratings,
    ratings_per_day: rpd,
    ratings_method: rpd != null ? 'lifetime' : null,
    price: Number(item.price ?? 0),
    offers_iap: true,
    content_rating: item.contentAdvisoryRating || null,
    website_url: item.sellerUrl || null,
    detail: {
      sizeBytes: item.fileSizeBytes ? Number(item.fileSizeBytes) : null,
      screenshots,
      releaseNotes: item.releaseNotes || null,
      description: item.description || null,
    },
  };
}

export async function searchAppStore(query, country = 'us', limit = 20) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${encodeURIComponent(country)}&entity=software&limit=${limit}`;
  const data = await fetchJson(url);
  return (data?.results ?? []).filter(r => r.trackId).map(r => normalizeItunesItem(r, country));
}

export async function lookupAppStoreDeveloper(artistId, country = 'us') {
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(artistId)}&entity=software&country=${encodeURIComponent(country)}&limit=50`;
  const data = await fetchJson(url);
  return (data?.results ?? []).filter(r => r.wrapperType === 'software' && r.trackId).map(r => normalizeItunesItem(r, country));
}

