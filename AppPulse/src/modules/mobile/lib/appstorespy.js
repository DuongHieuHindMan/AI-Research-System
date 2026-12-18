// AppstoreSpy REST API v1 connector (https://api.appstorespy.com/v1)
// Uses API-KEY header from process.env.APPSTORESPY_API_KEY, tracks X-Cost / X-Remaining-Credits,
// logs credit usage into SQLite credit_log, and gracefully handles plan/rate limits.
import { db, getSetting, parseJson, setSetting } from '../../../db.js';

const BASE_URL = 'https://api.appstorespy.com/v1';
const UA = 'GplayResearch/1.0 (+local)';

let cachedCredits = { fetchedAt: 0, remaining: null };

export function getSpyApiKey() {
  const key = (process.env.APPSTORESPY_API_KEY || '').trim();
  return key || null;
}

export function hasSpyApiKey() {
  return Boolean(getSpyApiKey());
}

/** A sync uses AppstoreSpy when a key is set, unless it was started for the other paid source (options.source 'orb'). */
export const spyEnabled = options => options?.source !== 'orb' && hasSpyApiKey();

function parseIntHeader(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function recordCreditEvent({ source, admin, subject, store, rows, cost, balance, status, error }) {
  const nowIso = new Date().toISOString();
  if (balance != null) {
    cachedCredits = { fetchedAt: Date.now(), remaining: balance };
    setSetting('credits', { remaining: balance, updatedAt: nowIso });
  }
  if (!source) return;
  // Record when credits changed or an API error occurred
  if ((cost != null && cost > 0) || error) {
    try {
      db.prepare(`
        INSERT INTO credit_log (at, kind, source, admin, subject, store, rows, change, balance, status, error)
        VALUES (?, 'call', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        nowIso,
        source,
        admin || null,
        subject || null,
        store || null,
        rows ?? null,
        cost ? -Math.abs(cost) : 0,
        balance ?? getSetting('credits', { remaining: null }).remaining ?? null,
        status ?? null,
        error || null
      );
    } catch {
      // Never break API flow on audit logging errors
    }
  }
}

/**
 * Low-level AppstoreSpy HTTP helper with automatic Retry-After on 429 and credit metering.
 */
export async function spyRequest(endpoint, {
  method = 'GET',
  query = null,
  body = null,
  source = null,
  admin = null,
  subject = null,
  store = null,
  timeoutMs = 20_000,
  retries = 2,
} = {}) {
  const apiKey = getSpyApiKey();
  if (!apiKey) {
    const err = new Error('Chưa cấu hình APPSTORESPY_API_KEY trong file .env');
    err.status = 400;
    throw err;
  }

  const url = new URL(`${BASE_URL}${endpoint}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v != null && v !== '') url.searchParams.set(k, String(v));
    }
  }

  const headers = {
    accept: 'application/json',
    'API-KEY': apiKey,
    'user-agent': UA,
  };
  let payload;
  if (body != null) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      method,
      headers,
      body: payload,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const cost = parseIntHeader(res.headers.get('x-cost'));
    const remaining = parseIntHeader(res.headers.get('x-remaining-credits'));

    if (res.status === 429 && attempt < retries) {
      const waitSec = Math.min(5, Math.max(1, Number(res.headers.get('retry-after')) || 1));
      await new Promise(r => setTimeout(r, waitSec * 1000));
      continue;
    }

    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }

    if (!res.ok) {
      const apiMsg = typeof data === 'object' && data
        ? (data.detail || data.error || data.message || JSON.stringify(data).slice(0, 160))
        : String(data || res.statusText);
      const errMsg = res.status === 403
        ? `AppstoreSpy từ chối truy cập (403): ${apiMsg}`
        : res.status === 402
          ? `Tài khoản AppstoreSpy không đủ credit (402): ${apiMsg}`
          : `AppstoreSpy HTTP ${res.status}: ${apiMsg}`;
      recordCreditEvent({
        source, admin, subject, store, rows: 0,
        cost: cost ?? 0, balance: remaining, status: res.status, error: String(apiMsg).slice(0, 240),
      });
      const err = new Error(errMsg);
      err.status = res.status;
      err.cost = cost;
      err.remaining = remaining;
      throw err;
    }

    const rowCount = Array.isArray(data) ? data.length : Array.isArray(data?.data) ? data.data.length : (data ? 1 : 0);
    recordCreditEvent({
      source, admin, subject, store, rows: rowCount,
      cost: cost ?? 0, balance: remaining, status: res.status, error: null,
    });

    return { status: res.status, data, cost, remaining };
  }
}

/**
 * Checks remaining credits at 0-credit cost using GET /play/info/countries.
 * Falls back to the latest stored credit balance if the 0-credit endpoint omits X-Remaining-Credits.
 */
export async function fetchSpyCredits({ fresh = false } = {}) {
  if (!hasSpyApiKey()) return { configured: false, remaining: null };

  const now = Date.now();
  if (!fresh && cachedCredits.remaining != null && now - cachedCredits.fetchedAt < 60_000) {
    return { configured: true, remaining: cachedCredits.remaining };
  }

  try {
    const res = await spyRequest('/play/info/countries', { method: 'GET', timeoutMs: 12_000 });
    if (res.remaining != null) {
      return { configured: true, remaining: res.remaining };
    }
  } catch (err) {
    if (err.remaining != null) return { configured: true, remaining: err.remaining };
    if (err.status === 403) {
      return { configured: true, remaining: null, error: err.message };
    }
  }

  const saved = getSetting('credits', { remaining: null });
  const remaining = Number.isSafeInteger(saved?.remaining) ? saved.remaining : null;
  if (remaining != null) cachedCredits = { fetchedAt: now, remaining };
  return { configured: true, remaining };
}

function normalizeSizeMb(raw) {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // AppstoreSpy returns bytes on /apps/{id} and sometimes MB or bytes on /apps/query
  return n > 10_000 ? Math.round((n / 1_048_576) * 10) / 10 : Math.round(n * 10) / 10;
}

function toIntOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function normalizeDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function normalizeAds(ads) {
  if (!ads || typeof ads !== 'object') return null;
  const hasVideo = Boolean(ads.video?.url);
  const hasImage = Boolean(ads.image?.url);
  const hasNet = Boolean(ads.network && (Array.isArray(ads.network) ? ads.network.length : true));
  if (!hasVideo && !hasImage && !hasNet) return null;
  return ads;
}

const GP_CAT_LABELS = {
  GAME_ACTION: 'Action', GAME_ADVENTURE: 'Adventure', GAME_ARCADE: 'Arcade', GAME_BOARD: 'Board',
  GAME_CARD: 'Card', GAME_CASINO: 'Casino', GAME_CASUAL: 'Casual', GAME_EDUCATIONAL: 'Educational',
  GAME_MUSIC: 'Music', GAME_PUZZLE: 'Puzzle', GAME_RACING: 'Racing', GAME_ROLE_PLAYING: 'Role Playing',
  GAME_SIMULATION: 'Simulation', GAME_SPORTS: 'Sports', GAME_STRATEGY: 'Strategy', GAME_TRIVIA: 'Trivia',
  GAME_WORD: 'Word',
};

const LABEL_TO_GP_CAT = {
  action: 'GAME_ACTION', adventure: 'GAME_ADVENTURE', arcade: 'GAME_ARCADE', board: 'GAME_BOARD',
  card: 'GAME_CARD', casino: 'GAME_CASINO', casual: 'GAME_CASUAL', educational: 'GAME_EDUCATIONAL',
  music: 'GAME_MUSIC', puzzle: 'GAME_PUZZLE', racing: 'GAME_RACING', 'role playing': 'GAME_ROLE_PLAYING',
  rpg: 'GAME_ROLE_PLAYING', simulation: 'GAME_SIMULATION', sports: 'GAME_SPORTS',
  strategy: 'GAME_STRATEGY', trivia: 'GAME_TRIVIA', word: 'GAME_WORD', family: 'GAME_CASUAL',
};

// The App Store names its game genres GAMES_PUZZLE…, Google Play GAME_PUZZLE…: both are read as Google Play's keys, so
// one category filter finds a game in both stores. The App Store has no Casual genre: its Family games count as Casual.
export function normalizeCategory(store, rawCat, rawType) {
  const isGame = String(rawType || '').toUpperCase() === 'GAME'
    || String(rawCat || '').toUpperCase().startsWith('GAME');
  const cats = new Set();
  let genre = isGame ? 'Casual' : 'Other';

  const parts = Array.isArray(rawCat)
    ? rawCat.map(String)
    : typeof rawCat === 'string' && rawCat
      ? rawCat.split(/[\/,>]/).map(s => s.trim()).filter(Boolean)
      : [];

  for (const p of parts) {
    const up = p.toUpperCase().replace(/^GAMES_/, 'GAME_');
    if (GP_CAT_LABELS[up]) {
      cats.add(up);
      genre = GP_CAT_LABELS[up];
    } else if (up === 'GAME_FAMILY') {
      cats.add('GAME_CASUAL');
      genre = 'Family';
    } else if (up !== 'GAMES' && up !== 'GAME' && up !== 'APPS' && up !== 'APP') {
      const clean = p.replace(/^GAMES?_/i, '').replace(/_/g, ' ').trim();
      const pretty = clean.replace(/\b\w/g, c => c.toUpperCase());
      if (pretty) genre = pretty;
      const mapped = LABEL_TO_GP_CAT[clean.toLowerCase()];
      if (mapped) cats.add(mapped);
      else if (pretty) cats.add(pretty);
    }
  }
  if (!cats.size && genre) cats.add(genre);
  return { kind: isGame ? 'game' : 'app', genre, categories: [...cats] };
}

/**
 * Normalizes a PlayApp / IosApp / NewPlayApp / NewIosApp row into Gplay Research's `spy` payload + store metadata.
 */
export function normalizeSpyApp(store, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? raw.bundle ?? '').trim();
  if (!id) return null;

  const revenueMonth = toIntOrNull(raw.revenue_month ?? raw.revenue);
  const revenueLifetime = toIntOrNull(raw.revenue_lifetime);
  const downloadsMonth = toIntOrNull(raw.downloads_month ?? raw.downloads);
  const downloadsLifetime = toIntOrNull(raw.downloads_lifetime);
  const downloadsExact = toIntOrNull(raw.downloads_exact ?? raw.installs_exact);
  const downloadsDaily = toIntOrNull(raw.downloads_daily ?? raw.ipd);
  const released = normalizeDate(raw.release_date ?? raw.released);
  const updated = normalizeDate(raw.update_date ?? raw.updated);
  const size = normalizeSizeMb(raw.size);
  const ads = normalizeAds(raw.ads);
  const { kind, genre, categories } = normalizeCategory(store, raw.category, raw.category_type ?? raw.type);
  const storeUrl = raw.url || (store === 'gp'
    ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`
    : `https://apps.apple.com/us/app/id${encodeURIComponent(id)}`);
  const screenshots = Array.isArray(raw.screenshots) ? raw.screenshots.filter(Boolean).slice(0, 8) : [];

  const spy = {
    revenue_month: revenueMonth,
    revenue_lifetime: revenueLifetime,
    downloads_month: downloadsMonth,
    downloads_lifetime: downloadsLifetime,
    downloads_exact: downloadsExact,
    downloads_daily: downloadsDaily,
    released,
    size,
    ads,
    advertised: raw.advertised ?? null,
    fetched_at: new Date().toISOString(),
  };

  return {
    id,
    store,
    kind,
    title: raw.name || id,
    developer: raw.developer_name || '',
    developer_id: raw.developer_id ? String(raw.developer_id) : null,
    publisher_country: raw.about_country ? String(raw.about_country).toUpperCase() : null,
    genre,
    categories,
    icon: raw.icon || '',
    url: storeUrl,
    bundle_id: raw.bundle ? String(raw.bundle) : id,
    country: (raw.country || 'us').toLowerCase(),
    released,
    updated,
    version: raw.version || null,
    offers_iap: Boolean(raw.iap),
    website_url: raw.website || raw.support || null,
    score: typeof raw.rating_avg === 'number' ? Math.round(raw.rating_avg * 10) / 10 : null,
    ratings: toIntOrNull(raw.rating_count),
    reviews: toIntOrNull(raw.review_count),
    installs: downloadsExact ?? downloadsLifetime ?? null,
    revenue_month: revenueMonth ?? 0,
    revenue_lifetime: revenueLifetime ?? 0,
    downloads_month: downloadsMonth ?? 0,
    downloads_lifetime: downloadsLifetime ?? downloadsExact ?? null,
    downloads_exact: downloadsExact,
    downloads_daily: downloadsDaily,
    detail: {
      summary: raw.description_short || null,
      description: raw.description_full || null,
      recentChanges: raw.whatsnew || null,
      screenshots,
      video: raw.video || raw.trailer || null,
      websiteUrl: raw.website || raw.support || null,
    },
    spy,
  };
}

const PLAY_QUERY_FIELDS = [
  'id', 'bundle', 'name', 'developer_name', 'developer_id', 'icon', 'category', 'category_type',
  'release_date', 'update_date', 'version', 'size', 'iap', 'about_country',
  'revenue_month', 'revenue_lifetime', 'downloads_month', 'downloads_lifetime',
  'downloads_daily', 'downloads_exact', 'ipd',
  'rating_avg', 'rating_count', 'review_count', 'ads', 'advertised', 'website', 'url',
];

const IOS_QUERY_FIELDS = [
  'id', 'bundle', 'name', 'developer_name', 'developer_id', 'icon', 'category', 'category_type',
  'release_date', 'update_date', 'version', 'size', 'iap',
  'revenue_month', 'revenue_lifetime', 'downloads_month', 'downloads_lifetime',
  'rating_avg', 'rating_count', 'review_count', 'ads', 'advertised', 'website', 'support', 'url',
];

const PLAY_CATALOGUE_FIELDS = [
  ...PLAY_QUERY_FIELDS,
  'description_short', 'description_full', 'whatsnew', 'screenshots', 'video',
];

const IOS_CATALOGUE_FIELDS = [
  ...IOS_QUERY_FIELDS,
  'description_short', 'description_full', 'whatsnew', 'screenshots', 'video',
];

/**
 * Batch fetches AppstoreSpy metrics for up to N app IDs on Google Play or App Store.
 * Uses POST /{play|ios}/apps/query (1 credit per call for up to 100 IDs).
 */
export async function fetchSpyBatchMetrics(store, ids, {
  country = 'US',
  source = 'sync:metrics',
  admin = null,
} = {}) {
  const out = new Map();
  if (!hasSpyApiKey() || !ids?.length) return out;

  const unique = [...new Set(ids.map(String).filter(Boolean))];
  const endpoint = store === 'gp' ? '/play/apps/query' : '/ios/apps/query';
  const fields = store === 'gp' ? PLAY_QUERY_FIELDS : IOS_QUERY_FIELDS;
  const cc = String(country || 'US').toUpperCase();

  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    try {
      const res = await spyRequest(endpoint, {
        method: 'POST',
        body: {
          limit: chunk.length,
          page: 1,
          country: cc,
          fields,
          filter: { id: chunk },
        },
        source,
        admin,
        subject: `${chunk.length} apps`,
        store,
      });
      const rows = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [];
      for (const raw of rows) {
        const norm = normalizeSpyApp(store, raw);
        if (norm) out.set(norm.id, norm);
      }
    } catch (err) {
      if (err.status === 402 || err.status === 403) break;
    }
  }
  return out;
}

/**
 * Expands the database catalogue directly from AppstoreSpy (1 credit per 100 apps).
 */
export async function fetchSpyCatalogue(store, {
  kind = 'game',
  country = 'US',
  limit = 100,
  pages = 2,
  sort = '-revenue_month',
  releaseFrom = null,
  source = 'sync:catalogue',
  admin = null,
} = {}) {
  if (!hasSpyApiKey()) return [];
  const endpoint = store === 'gp' ? '/play/apps/query' : '/ios/apps/query';
  const fields = store === 'gp' ? PLAY_CATALOGUE_FIELDS : IOS_CATALOGUE_FIELDS;
  const cc = String(country || 'US').toUpperCase();
  const filter = {
    published: true,
    category_type: kind === 'app' ? 'APP' : 'GAME',
  };
  if (releaseFrom) filter.release_date = { gte: releaseFrom };

  const out = [];
  for (let page = 1; page <= pages; page++) {
    try {
      const res = await spyRequest(endpoint, {
        method: 'POST',
        body: { limit, page, country: cc, sort, fields, filter },
        source,
        admin,
        subject: `${kind} ${sort}${releaseFrom ? ` >=${releaseFrom}` : ''} p${page}`,
        store,
      });
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      for (const raw of rows) {
        const norm = normalizeSpyApp(store, raw);
        if (norm) out.push(norm);
      }
      if (rows.length < limit) break;
    } catch (err) {
      if (err.status === 402 || err.status === 403) break;
    }
  }
  return out;
}

/**
 * Fetches a single app from AppstoreSpy (GET /{play|ios}/apps/{id}, 1 credit per call).
 */
export async function fetchSpyAppById(store, id, {
  country = 'US',
  source = 'detail',
  admin = null,
} = {}) {
  if (!hasSpyApiKey() || !id) return null;
  const endpoint = store === 'gp'
    ? `/play/apps/${encodeURIComponent(id)}`
    : `/ios/apps/${encodeURIComponent(id)}`;
  const res = await spyRequest(endpoint, {
    method: 'GET',
    query: { country: String(country || 'US').toUpperCase() },
    source,
    admin,
    subject: String(id),
    store,
  });
  return normalizeSpyApp(store, res.data);
}

/**
 * Searches AppstoreSpy catalogue by name or IDs for a store (`gp` or `ios`).
 * Uses POST /apps/query (1 credit/call); falls back to GET /apps?q=... on 403 (Free/Premium GP).
 */
export async function searchSpyApps(store, {
  name = null,
  ids = null,
  limit = 30,
  country = 'US',
  admin = null,
} = {}) {
  if (!hasSpyApiKey()) return [];
  const cc = String(country || 'US').toUpperCase();
  const capped = Math.min(50, Math.max(1, Number(limit) || 30));

  if (Array.isArray(ids) && ids.length) {
    const cleanIds = ids.map(s => String(s).trim()).filter(Boolean);
    const filtered = store === 'gp'
      ? cleanIds.filter(s => s.includes('.'))
      : cleanIds.filter(s => /^\d{5,}$/.test(s) || /^id\d{5,}$/i.test(s)).map(s => s.replace(/^id/i, ''));
    if (!filtered.length) return [];

    try {
      const endpoint = store === 'gp' ? '/play/apps/query' : '/ios/apps/query';
      const fields = store === 'gp' ? PLAY_QUERY_FIELDS : IOS_QUERY_FIELDS;
      const res = await spyRequest(endpoint, {
        method: 'POST',
        body: { limit: filtered.length, page: 1, country: cc, fields, filter: { id: filtered } },
        source: 'search',
        admin,
        subject: filtered.join(', '),
        store,
      });
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      return rows.map(r => normalizeSpyApp(store, r)).filter(Boolean);
    } catch (err) {
      if (err.status === 403 && store === 'gp') {
        const single = await fetchSpyAppById('gp', filtered[0], { country: cc, source: 'search', admin }).catch(() => null);
        return single ? [single] : [];
      }
      throw err;
    }
  }

  const term = String(name || '').trim();
  if (!term) return [];

  try {
    const endpoint = store === 'gp' ? '/play/apps/query' : '/ios/apps/query';
    const fields = store === 'gp' ? PLAY_QUERY_FIELDS : IOS_QUERY_FIELDS;
    const res = await spyRequest(endpoint, {
      method: 'POST',
      body: {
        limit: capped,
        page: 1,
        country: cc,
        sort: '-revenue_month',
        fields,
        filter: { name: term, published: true },
      },
      source: 'search',
      admin,
      subject: term,
      store,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map(r => normalizeSpyApp(store, r)).filter(Boolean);
  } catch (err) {
    if (err.status === 403) {
      const endpoint = store === 'gp' ? '/play/apps' : '/ios/apps';
      const res = await spyRequest(endpoint, {
        method: 'GET',
        query: { q: term, published: 'true', country: cc, limit: capped },
        source: 'search',
        admin,
        subject: term,
        store,
      });
      const rows = Array.isArray(res.data) ? res.data : [];
      return rows.map(r => normalizeSpyApp(store, r)).filter(Boolean);
    }
    throw err;
  }
}

function last12FullMonthsRange(now = new Date()) {
  const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const startDate = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() - 11, 1));
  return {
    start: startDate.toISOString().slice(0, 10),
    end: endDate.toISOString().slice(0, 10),
  };
}

/**
 * Fetches last 12 months of revenue & download estimates from GET /{play|ios}/estimates.
 */
export async function fetchSpyMonthly(store, id, {
  source = 'detail',
  admin = null,
} = {}) {
  if (!hasSpyApiKey() || !id) return null;
  const endpoint = store === 'gp' ? '/play/estimates' : '/ios/estimates';
  const { start, end } = last12FullMonthsRange();

  const res = await spyRequest(endpoint, {
    method: 'GET',
    query: { id: String(id), start, end },
    source,
    admin,
    subject: String(id),
    store,
  });

  const rows = Array.isArray(res.data) ? res.data : [];
  const months = rows
    .filter(r => r && r.month)
    .map(r => ({
      month: String(r.month).slice(0, 7),
      downloads: toIntOrNull(r.downloads),
      revenue: toIntOrNull(r.revenue),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  return {
    fetchedAt: new Date().toISOString(),
    months,
  };
}

/**
 * Fetches smoothed daily installs for a Google Play app from GET /play/apps/{id}/installs_daily.
 */
export async function fetchSpyDaily(id, {
  source = 'detail',
  admin = null,
} = {}) {
  if (!hasSpyApiKey() || !id) return null;
  const start = new Date(Date.now() - 360 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date().toISOString().slice(0, 10);

  const res = await spyRequest(`/play/apps/${encodeURIComponent(id)}/installs_daily`, {
    method: 'GET',
    query: { start, end, smooth: 'true' },
    source,
    admin,
    subject: String(id),
    store: 'gp',
  });

  const rows = Array.isArray(res.data) ? res.data : [];
  const daily = rows
    .filter(r => r && r.date && r.ipd != null)
    .map(r => ({ date: String(r.date).slice(0, 10), ipd: toIntOrNull(r.ipd) ?? 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    fetchedAt: new Date().toISOString(),
    daily,
  };
}

const inFlightCharts = new Map();
// A chart seen again within a week is read from the database; older than that, it is bought again.
const CHART_MAX_AGE_MS = 7 * 86_400_000;

/**
 * Fetches missing 12-month history (and Google Play daily installs when requested)
 * and persists the merged result into `apps.monthly_json`.
 * Deduplicates concurrent requests for the same (store, id).
 */
export function fetchAndSaveSpyChart(store, id, {
  includeDaily = false,
  force = false,
  refreshDaily = false,
  source = 'detail',
  admin = null,
} = {}) {
  const key = `${store}:${id}:${includeDaily ? 1 : 0}:${force ? 1 : 0}:${refreshDaily ? 1 : 0}`;
  const existingPromise = inFlightCharts.get(key);
  if (existingPromise) return existingPromise;

  const work = (async () => {
    const row = db.prepare('SELECT monthly_json, downloads_daily FROM apps WHERE store = ? AND id = ?').get(store, String(id));
    if (!row) {
      const err = new Error('Không tìm thấy game');
      err.status = 404;
      throw err;
    }
    const prev = parseJson(row.monthly_json, null) ?? {};
    // A months list that came back empty still counts as fetched (the source has no figure), so it is not asked for again until it is stale.
    const hasMonths = Array.isArray(prev.months);
    const hasDaily = Array.isArray(prev.daily) ? prev.daily.length > 0 : Boolean(prev.daily?.ipd?.length);
    // Each part is as old as its own last fetch; `fetchedAt` is the months' (it dates their axis), `dailyFetchedAt` the daily's.
    const age = at => (Date.parse(at ?? '') ? Date.now() - Date.parse(at) : Infinity);
    const monthsStale = age(prev.fetchedAt) > CHART_MAX_AGE_MS;
    const dailyStale = age(prev.dailyFetchedAt ?? prev.fetchedAt) > CHART_MAX_AGE_MS;

    // Credits are spent only when the part is missing or more than a week old; a fresh chart is read back as it is.
    const needMonths = force || !hasMonths || monthsStale;
    // `refreshDaily` re-fetches only the daily installs (3 credits), never the 12 months (1 credit); the daily job alone sets it.
    const needDaily = store === 'gp' && includeDaily && (force || refreshDaily || !hasDaily || dailyStale);
    if (!needMonths && !needDaily) return prev;

    const [mRes, dRes] = await Promise.allSettled([
      needMonths ? fetchSpyMonthly(store, id, { source, admin }) : Promise.resolve(null),
      needDaily ? fetchSpyDaily(id, { source, admin }) : Promise.resolve(null),
    ]);

    const monthsData = mRes.status === 'fulfilled' ? mRes.value : null;
    const dailyData = dRes.status === 'fulfilled' ? dRes.value : null;
    if (!monthsData && !dailyData) {
      if (mRes.status === 'rejected') throw mRes.reason;
      if (dRes.status === 'rejected') throw dRes.reason;
      return prev;
    }

    const next = {
      ...prev,
      fetchedAt: monthsData?.fetchedAt ?? prev.fetchedAt ?? dailyData?.fetchedAt ?? new Date().toISOString(),
      ...(monthsData ? { months: monthsData.months } : {}),
      ...(dailyData ? { daily: dailyData.daily, dailyFetchedAt: dailyData.fetchedAt } : {}),
    };
    db.prepare('UPDATE apps SET monthly_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(next), store, String(id));
    return next;
  })().finally(() => {
    inFlightCharts.delete(key);
  });

  inFlightCharts.set(key, work);
  return work;
}

