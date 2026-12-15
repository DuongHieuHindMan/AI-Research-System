import { db, getSetting, parseJson } from './db.js';
import { fetchAppStoreChart, lookupAppStoreBatch } from './sources/appstore.js';
import { fetchGooglePlayChart, fetchGooglePlayDetail } from './sources/googleplay.js';
import { fetchAppAdsTxt, fetchSensorTowerBatch } from './sources/estimates.js';
import { loadPlatforms, platforms } from './core/registry.js';
import { runPlatformSync } from './core/sync-runner.js';

export const syncState = {
  running: false,
  step: 0,
  steps: 0,
  phase: '',
  done: 0,
  total: 0,
  errors: 0,
  log: [],
  error: null,
};

function normalizeTitle(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/\s*[:\-–—|].*$/, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim();
}

function normalizeDev(d) {
  return String(d || '')
    .toLowerCase()
    .replace(/\b(inc|ltd|llc|pte|co|corp|limited|gmbh|games|studio|studios|entertainment|interactive|technology|mobile)\b/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim();
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const results = [];
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function isCjk(text) {
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(String(text || ''));
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'you', 'from', 'that', 'this', 'are', 'have', 'will', 'can', 'all', 'more',
  'play', 'game', 'games', 'free', 'new', 'best', 'fun', 'now', 'get', 'into', 'out', 'make', 'like', 'just', 'time',
  'world', 'players', 'experience', 'features', 'app', 'use', 'one', 'two', 'over', 'most', 'also', 'every', 'way',
  'through', 'their', 'they', 'them', 'our', 'has', 'was', 'were', 'been', 'not', 'but', 'what', 'when', 'where',
  'how', 'who', 'which', 'about', 'can', 'will', 'only', 'other', 'than', 'then', 'its', 'any', 'each', 'some',
  'many', 'much', 'very', 'even', 'back', 'after', 'before', 'while', 'where', 'here', 'there', 'start', 'download',
  'level', 'levels', 'unlock', 'collect', 'enjoy', 'challenge', 'challenges', 'friends', 'mode', 'modes', 'rewards',
  'offline', 'online', 'mobile', 'android', 'iphone', 'ipad', 'apple', 'google', 'store', 'update', 'version',
  'privacy', 'policy', 'terms', 'service', 'support', 'contact', 'http', 'https', 'www', 'com', 'net', 'org',
]);

function upsertAppRow(a) {
  const existing = db.prepare('SELECT store, id, countries_json, sensortower_json, appmagic_json, enrich_json, meta_ads_json, apple_ads_json, admob_json, apk_json, monthly_json FROM apps WHERE store = ? AND id = ?').get(a.store, a.id);
  const countries = new Set(parseJson(existing?.countries_json, []));
  if (a.country) countries.add(a.country);
  for (const c of a.countries ?? []) countries.add(c);

  const st = a.sensortower ?? parseJson(existing?.sensortower_json, null);
  const am = a.appmagic ?? parseJson(existing?.appmagic_json, null);
  const enrich = a.enrich ?? parseJson(existing?.enrich_json, null);
  const metaAds = a.metaAds ?? parseJson(existing?.meta_ads_json, null);
  const appleAds = a.appleAds ?? parseJson(existing?.apple_ads_json, null);
  const admob = a.admob ?? parseJson(existing?.admob_json, null);
  const apk = a.apk ?? parseJson(existing?.apk_json, null);
  const monthly = a.monthly ?? parseJson(existing?.monthly_json, null);

  const revMonth = a.revenue_month ?? st?.revenue ?? 0;
  const dlMonth = a.downloads_month ?? st?.downloads ?? 0;
  const spy = {
    revenue_month: revMonth || null,
    downloads_month: dlMonth || null,
    revenue_lifetime: null,
    downloads_exact: a.downloads_exact ?? null,
    downloads_lifetime: a.downloads_lifetime ?? a.installs ?? null,
    downloads_daily: a.downloads_daily ?? null,
    released: a.released ?? null,
  };

  db.prepare(`
    INSERT INTO apps (
      store, id, kind, title, developer, developer_id, publisher_country, genre,
      categories_json, taxonomy_json, tags_json, icon, url, bundle_id, country,
      released, beta, updated, version, score, ratings, ratings_per_day, ratings_method,
      reviews, price, offers_iap, iap_range, ad_supported, content_rating,
      installs, installs_text, downloads_exact, downloads_lifetime, downloads_daily,
      downloads_month, revenue_month, revenue_lifetime, free_rank, free_other_rank, free_other_category,
      monthly_json, detail_json, spy_json, admob_json, apk_json,
      sensortower_json, appmagic_json, enrich_json, meta_ads_json, apple_ads_json,
      countries_json, fresh, fresh_latest, has_this_month, signal_kind, signal_iaa, signal_fresh, wave_index, is_local_cjk
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(store, id) DO UPDATE SET
      kind = excluded.kind,
      title = excluded.title,
      developer = COALESCE(NULLIF(excluded.developer, ''), apps.developer),
      developer_id = COALESCE(excluded.developer_id, apps.developer_id),
      publisher_country = COALESCE(excluded.publisher_country, apps.publisher_country),
      genre = COALESCE(NULLIF(excluded.genre, ''), apps.genre),
      categories_json = excluded.categories_json,
      icon = COALESCE(NULLIF(excluded.icon, ''), apps.icon),
      url = COALESCE(NULLIF(excluded.url, ''), apps.url),
      bundle_id = COALESCE(excluded.bundle_id, apps.bundle_id),
      released = COALESCE(excluded.released, apps.released),
      updated = COALESCE(excluded.updated, apps.updated),
      version = COALESCE(excluded.version, apps.version),
      score = COALESCE(excluded.score, apps.score),
      ratings = COALESCE(excluded.ratings, apps.ratings),
      ratings_per_day = COALESCE(excluded.ratings_per_day, apps.ratings_per_day),
      ratings_method = COALESCE(excluded.ratings_method, apps.ratings_method),
      reviews = COALESCE(excluded.reviews, apps.reviews),
      price = excluded.price,
      offers_iap = excluded.offers_iap,
      iap_range = COALESCE(excluded.iap_range, apps.iap_range),
      ad_supported = excluded.ad_supported,
      content_rating = COALESCE(excluded.content_rating, apps.content_rating),
      installs = COALESCE(excluded.installs, apps.installs),
      installs_text = COALESCE(excluded.installs_text, apps.installs_text),
      downloads_exact = COALESCE(excluded.downloads_exact, apps.downloads_exact),
      downloads_lifetime = COALESCE(excluded.downloads_lifetime, apps.downloads_lifetime),
      downloads_daily = COALESCE(excluded.downloads_daily, apps.downloads_daily),
      downloads_month = CASE WHEN excluded.downloads_month > 0 THEN excluded.downloads_month ELSE apps.downloads_month END,
      revenue_month = CASE WHEN excluded.revenue_month > 0 THEN excluded.revenue_month ELSE apps.revenue_month END,
      free_rank = COALESCE(excluded.free_rank, apps.free_rank),
      detail_json = excluded.detail_json,
      spy_json = excluded.spy_json,
      admob_json = COALESCE(excluded.admob_json, apps.admob_json),
      apk_json = COALESCE(excluded.apk_json, apps.apk_json),
      sensortower_json = COALESCE(excluded.sensortower_json, apps.sensortower_json),
      countries_json = excluded.countries_json,
      has_this_month = excluded.has_this_month,
      is_local_cjk = excluded.is_local_cjk
  `).run(
    a.store, a.id, a.kind || 'game', a.title, a.developer || '', a.developer_id || null, a.publisher_country || st?.publisher_country || null, a.genre || 'Other',
    JSON.stringify(a.categories ?? []), JSON.stringify(a.taxonomy ?? {}), JSON.stringify(a.tags ?? []),
    a.icon || st?.icon_url || '', a.url || '', a.bundle_id || a.id, a.country || 'us',
    a.released || st?.release_date || null, a.beta || null, a.updated || st?.updated_date || null, a.version || null,
    a.score ?? st?.rating ?? null, a.ratings ?? st?.rating_count ?? null, a.ratings_per_day ?? null, a.ratings_method ?? null,
    a.reviews ?? null, a.price ?? 0, a.offers_iap ? 1 : 0, a.iap_range ?? null, a.ad_supported ? 1 : 0, a.content_rating ?? null,
    a.installs ?? null, a.installs_text ?? null, a.downloads_exact ?? null, a.downloads_lifetime ?? a.installs ?? null, a.downloads_daily ?? null,
    dlMonth, revMonth, a.revenue_lifetime ?? 0, a.free_rank ?? null, null, null,
    monthly ? JSON.stringify(monthly) : null, JSON.stringify({ ...(a.detail ?? {}), websiteUrl: a.website_url || st?.website_url || a.detail?.websiteUrl || null }),
    JSON.stringify(spy), admob ? JSON.stringify(admob) : null, apk ? JSON.stringify(apk) : null,
    st ? JSON.stringify(st) : null, am ? JSON.stringify(am) : null, enrich ? JSON.stringify(enrich) : null,
    metaAds ? JSON.stringify(metaAds) : null, appleAds ? JSON.stringify(appleAds) : null,
    JSON.stringify([...countries]), existing ? 0 : 1, existing ? 0 : 1, (revMonth > 0 || dlMonth > 0) ? 1 : 0,
    null, 0, existing ? 0 : 1, null, isCjk(a.title) || ['cn', 'tw', 'jp', 'kr'].includes((a.publisher_country || '').toLowerCase()) ? 1 : 0
  );
}

export function rebuildPairsSignalsWavesAndLinks() {
  // 1. Auto-pair GP <-> iOS by normalized title (+ developer check)
  const gpApps = db.prepare("SELECT id, title, developer, kind FROM apps WHERE store = 'gp'").all();
  const iosApps = db.prepare("SELECT id, title, developer, kind FROM apps WHERE store = 'ios'").all();
  const splitSet = new Set(db.prepare("SELECT gp_id || ':' || ios_id AS k FROM pairs WHERE status = 'split'").all().map(r => r.k));
  const iosByTitle = new Map();
  for (const a of iosApps) {
    const nt = normalizeTitle(a.title);
    if (!nt || nt.length < 2) continue;
    if (!iosByTitle.has(nt)) iosByTitle.set(nt, []);
    iosByTitle.get(nt).push(a);
  }
  const insertPair = db.prepare('INSERT OR IGNORE INTO pairs (gp_id, ios_id, status, pair_group) VALUES (?, ?, ?, ?)');
  for (const g of gpApps) {
    const nt = normalizeTitle(g.title);
    const matches = iosByTitle.get(nt) ?? [];
    if (!matches.length) continue;
    const gDev = normalizeDev(g.developer);
    const exactDev = matches.find(m => {
      const mDev = normalizeDev(m.developer);
      return mDev && gDev && (mDev.includes(gDev) || gDev.includes(mDev));
    });
    const best = exactDev || (matches.length === 1 ? matches[0] : null);
    if (best && !splitSet.has(`${g.id}:${best.id}`)) {
      insertPair.run(g.id, best.id, exactDev ? 'paired' : 'candidate', matches.length > 1 ? 'multi' : 'near');
    }
  }

  // 2. Signals (Game nổi bật & App nổi bật)
  const now = Date.now();
  const allApps = db.prepare('SELECT store, id, kind, title, developer, released, revenue_month, downloads_month, detail_json, admob_json, icon FROM apps').all();
  const updSignal = db.prepare('UPDATE apps SET signal_kind = ?, signal_iaa = ?, signal_fresh = ?, wave_index = NULL WHERE store = ? AND id = ?');
  for (const a of allApps) {
    const ageDays = a.released ? Math.round((now - Date.parse(a.released)) / 86_400_000) : 9999;
    const isApp = a.kind === 'app';
    const revFloor = isApp ? 20_000 : 30_000;
    const dlFloor = isApp ? 200_000 : 500_000;
    const isIaa = (a.downloads_month ?? 0) >= dlFloor && (a.revenue_month ?? 0) < revFloor;
    const qualifies = ageDays <= 540 && ((a.revenue_month ?? 0) >= revFloor || (a.downloads_month ?? 0) >= dlFloor);
    let sigKind = null;
    if (qualifies) {
      if (ageDays <= 180) sigKind = 'launch';
      else if ((a.revenue_month ?? 0) >= 1_000_000 || (a.downloads_month ?? 0) >= 1_000_000) sigKind = isApp ? 'launch' : 'growth';
      else sigKind = isApp ? 'launch' : 'steady';
    }
    updSignal.run(sigKind, isIaa ? 1 : 0, ageDays <= 90 ? 1 : 0, a.store, a.id);
  }

  // 3. Waves (Chủ đề nổi bật) from real descriptions
  db.exec('DELETE FROM waves');
  const insWave = db.prepare('INSERT INTO waves (wave_index, kind, words_json, developers, downloads_month, revenue_month) VALUES (?, ?, ?, ?, ?, ?)');
  const setWave = db.prepare('UPDATE apps SET wave_index = ? WHERE store = ? AND id = ?');
  for (const kind of ['game', 'app']) {
    const items = allApps.filter(a => a.kind === kind);
    const wordApps = new Map();
    for (const a of items) {
      const desc = `${a.title} ${parseJson(a.detail_json, {})?.description ?? ''}`.toLowerCase();
      const words = new Set((desc.match(/[a-z]{4,14}/g) ?? []).filter(w => !STOPWORDS.has(w)));
      for (const w of words) {
        if (!wordApps.has(w)) wordApps.set(w, []);
        wordApps.get(w).push(a);
      }
    }
    // Pick top distinct thematic buckets with >= 3 apps from >= 2 developers
    const candidates = [...wordApps.entries()]
      .filter(([, list]) => list.length >= 3 && new Set(list.map(x => x.developer)).size >= 2)
      .sort((a, b) => b[1].reduce((s, x) => s + (x.downloads_month ?? 0), 0) - a[1].reduce((s, x) => s + (x.downloads_month ?? 0), 0));

    const usedApps = new Set();
    let waveIdx = 0;
    for (const [word, list] of candidates) {
      if (waveIdx >= 10) break;
      const freshMembers = list.filter(x => !usedApps.has(`${x.store}:${x.id}`));
      if (freshMembers.length < 3) continue;
      const relatedWords = [word];
      // Find co-occurring descriptive words inside this cluster
      const coCounts = new Map();
      for (const a of freshMembers) {
        const desc = `${a.title} ${parseJson(a.detail_json, {})?.description ?? ''}`.toLowerCase();
        for (const w of new Set((desc.match(/[a-z]{4,14}/g) ?? []).filter(w => !STOPWORDS.has(w) && w !== word))) {
          coCounts.set(w, (coCounts.get(w) ?? 0) + 1);
        }
      }
      for (const [cw] of [...coCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) relatedWords.push(cw);

      const dlSum = freshMembers.reduce((s, x) => s + (x.downloads_month ?? 0), 0);
      const revSum = freshMembers.reduce((s, x) => s + (x.revenue_month ?? 0), 0);
      const devs = new Set(freshMembers.map(x => x.developer)).size;
      insWave.run(waveIdx, kind, JSON.stringify(relatedWords), devs, dlSum, revSum);
      for (const a of freshMembers) {
        setWave.run(waveIdx, a.store, a.id);
        usedApps.add(`${a.store}:${a.id}`);
      }
      waveIdx++;
    }
  }

  // 4. AdMob Linked Stores (Store liên kết) built from real app-ads.txt pub-XXXX matches
  db.exec('DELETE FROM linked_groups');
  const byPub = new Map();
  for (const a of allApps) {
    const admob = parseJson(a.admob_json, null);
    for (const p of admob?.pubs ?? []) {
      if (!byPub.has(p.id)) byPub.set(p.id, []);
      byPub.get(p.id).push(a);
    }
  }
  const insLinked = db.prepare('INSERT INTO linked_groups (members_json, accounts_json, games_json, revenue_month, downloads_month) VALUES (?, ?, ?, ?, ?)');
  const seenDevGroup = new Set();
  for (const [pubId, list] of byPub.entries()) {
    if (list.length < 2) continue;
    const byAcc = new Map();
    for (const a of list) {
      const k = `${a.store}:${a.developer}`;
      if (!byAcc.has(k)) byAcc.set(k, { store: a.store, id: a.id, developer: a.developer, revenue_month: 0, downloads_month: 0, via: [pubId], confirmed: true, games: [] });
      const acc = byAcc.get(k);
      acc.revenue_month += a.revenue_month ?? 0;
      acc.downloads_month += a.downloads_month ?? 0;
      acc.games.push(a);
    }
    const accounts = [...byAcc.values()];
    const sigKey = accounts.map(a => `${a.store}:${a.developer}`).sort().join('|');
    if (seenDevGroup.has(sigKey)) continue;
    seenDevGroup.add(sigKey);

    const members = accounts.map(a => ({ store: a.store, id: a.id, developer: a.developer }));
    const games = [];
    accounts.forEach((acc, n) => {
      for (const g of acc.games) {
        games.push({ account: n, store: g.store, id: g.id, title: g.title, developer: g.developer, icon: g.icon, downloads_month: g.downloads_month ?? 0, revenue_month: g.revenue_month ?? 0 });
      }
    });
    const totalRev = accounts.reduce((s, a) => s + a.revenue_month, 0);
    const totalDl = accounts.reduce((s, a) => s + a.downloads_month, 0);
    insLinked.run(JSON.stringify(members), JSON.stringify(accounts.map(({ games: _g, ...rest }) => rest)), JSON.stringify(games), totalRev, totalDl);
  }

  // 5. Every platform module links its own games to their mobile counterparts.
  const mobileByTitle = new Map();
  for (const a of allApps) {
    const nt = normalizeTitle(a.title);
    if (!nt || nt.length < 3) continue;
    if (!mobileByTitle.has(nt)) mobileByTitle.set(nt, []);
    mobileByTitle.get(nt).push(a);
  }
  const appByStoreId = new Map(allApps.map(a => [`${a.store}:${a.id}`, a]));
  const index = { matchTitle: t => mobileByTitle.get(normalizeTitle(t)) ?? [], normalizeTitle, appByStoreId };
  for (const p of platforms()) p.linkMobile?.(index);
}

const logStep = (phase, done, total, errors, t0) => syncState.log.push({ phase, done, total, errors, ms: Date.now() - t0 });

// Platform modules that sync from free public sources (everything except the mobile stores).
const freePlatforms = () => platforms().filter(p => p.free !== false && p.sources.length);

/** Runs each wanted platform module in turn, one sync step per platform; fills result[<platform id>]. */
async function syncModulePlatforms(wanted, result) {
  for (const p of freePlatforms().filter(p => wanted.has(p.id))) {
    const t0 = Date.now();
    syncState.step++;
    syncState.phase = p.sync?.label ?? `Đồng bộ ${p.label}`;
    syncState.total = p.sources.length;
    syncState.done = 0;
    try {
      const out = await runPlatformSync(p, { onSourceDone: () => { syncState.done++; } });
      result[p.id] = out.result;
      syncState.errors += out.errors;
      logStep(syncState.phase, out.count, out.count, out.errors, t0);
    } catch {
      syncState.errors++;
      logStep(syncState.phase, 0, syncState.total, 1, t0);
    }
  }
}

/** Fast sync of every free platform module (all but the mobile stores). */
export async function runFreeSourcesSync({ sources = freePlatforms().map(p => p.id) } = {}) {
  if (syncState.running) return syncState;
  const startedAt = new Date().toISOString();
  const wanted = new Set(sources);
  const steps = freePlatforms().filter(p => wanted.has(p.id)).length + 1;
  Object.assign(syncState, { running: true, step: 0, steps, phase: 'Khởi tạo nguồn miễn phí', done: 0, total: 0, errors: 0, log: [], error: null });
  const result = { charts: [], details: [], spy: [] };

  try {
    await syncModulePlatforms(wanted, result);
    const t0 = Date.now();
    syncState.step++;
    syncState.phase = 'Cập nhật liên kết đa nền tảng';
    rebuildPairsSignalsWavesAndLinks();
    logStep(syncState.phase, 1, 1, 0, t0);

    db.prepare('INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error) VALUES (?, ?, ?, ?, ?, ?)').run(
      startedAt, new Date().toISOString(),
      JSON.stringify({ source: 'public', kinds: [], ...Object.fromEntries(freePlatforms().map(p => [p.id, wanted.has(p.id)])) }),
      JSON.stringify(result), syncState.errors, null
    );
  } catch (err) {
    syncState.error = err.message;
  } finally {
    syncState.running = false;
  }
  return syncState;
}

/**
 * Runs a full real zero-cost sync from Google Play, App Store, Sensor Tower public API,
 * app-ads.txt, and Steam into SQLite.
 */
export async function runRealSync({
  countries = ['us'],
  stores = ['gp', 'ios'],
  limitPerChart = 30,
  clearMock = false,
} = {}) {
  if (syncState.running) return syncState;

  // A platform module syncs unless the sync settings turn its id off.
  const settings = getSetting('sync', { game: true, app: true, auto: 'off' });
  const doGames = settings.game !== false;
  const doApps = settings.app !== false;
  const wantedPlatforms = new Set(freePlatforms().map(p => p.id).filter(id => settings[id] !== false));

  const startedAt = new Date().toISOString();
  const today = new Date().toLocaleDateString('en-CA');
  const totalSteps = 4 + wantedPlatforms.size + 1;
  Object.assign(syncState, { running: true, step: 0, steps: totalSteps, phase: 'Khởi tạo', done: 0, total: 0, errors: 0, log: [], error: null });

  const result = { charts: [], details: [], spy: [] };
  const recordStep = (phase, done, total, errors, t0) => {
    syncState.log.push({ phase, done, total, errors, ms: Date.now() - t0 });
  };

  try {
    if (clearMock) {
      // Remove mock SVG-icon entries so only real store items remain
      db.exec("DELETE FROM apps WHERE icon LIKE '/icon/local/%'; DELETE FROM pairs;");
      for (const p of platforms()) p.clearMock?.();
    }

    // STEP 1: Fetch Store Charts (App Store & Google Play)
    let t0 = Date.now();
    syncState.step = 1;
    syncState.phase = 'Tải bảng xếp hạng Google Play & App Store';
    const gpTargets = new Map(); // id -> { kind, free_rank, country, chartMeta }
    const iosTargets = new Map();
    const chartJobs = [];
    for (const country of countries) {
      if (stores.includes('gp') && doGames) {
        chartJobs.push({ store: 'gp', country, chart: 'free', kind: 'game' });
        chartJobs.push({ store: 'gp', country, chart: 'grossing', kind: 'game' });
      }
      if (stores.includes('gp') && doApps) {
        chartJobs.push({ store: 'gp', country, chart: 'free', kind: 'app' });
      }
      if (stores.includes('ios') && doGames) {
        chartJobs.push({ store: 'ios', country, chart: 'free', kind: 'game' });
        chartJobs.push({ store: 'ios', country, chart: 'grossing', kind: 'game' });
      }
      if (stores.includes('ios') && doApps) {
        chartJobs.push({ store: 'ios', country, chart: 'free', kind: 'app' });
      }
    }
    syncState.total = chartJobs.length;
    syncState.done = 0;
    let chartErrors = 0;

    await runPool(chartJobs, 4, async job => {
      try {
        if (job.store === 'gp') {
          const rows = await fetchGooglePlayChart({ country: job.country, chart: job.chart, kind: job.kind, limit: limitPerChart });
          for (const r of rows) {
            const prev = gpTargets.get(r.id);
            gpTargets.set(r.id, {
              id: r.id,
              kind: job.kind,
              country: job.country,
              free_rank: job.chart === 'free' ? Math.min(prev?.free_rank ?? 9999, r.rank) : (prev?.free_rank ?? null),
              countries: new Set([...(prev?.countries ?? []), job.country]),
              fallback: r,
            });
          }
          result.charts.push({ store: 'gp', country: job.country, ok: rows.length, failed: 0 });
        } else {
          const rows = await fetchAppStoreChart({ country: job.country, chart: job.chart, kind: job.kind, limit: limitPerChart });
          for (const r of rows) {
            const prev = iosTargets.get(r.id);
            iosTargets.set(r.id, {
              id: r.id,
              kind: job.kind,
              country: job.country,
              free_rank: job.chart === 'free' ? Math.min(prev?.free_rank ?? 9999, r.rank) : (prev?.free_rank ?? null),
              countries: new Set([...(prev?.countries ?? []), job.country]),
              fallback: r,
            });
          }
          result.charts.push({ store: 'ios', country: job.country, ok: rows.length, failed: 0 });
        }
      } catch {
        chartErrors++;
        syncState.errors++;
        result.charts.push({ store: job.store, country: job.country, ok: 0, failed: 1 });
      } finally {
        syncState.done++;
      }
    });
    recordStep(syncState.phase, syncState.done, syncState.total, chartErrors, t0);

    // STEP 2: Fetch Full Details (iTunes Batch Lookup + Google Play Details)
    t0 = Date.now();
    syncState.step = 2;
    syncState.phase = 'Tải chi tiết, icon thật & screenshot từ Store';
    const gpList = [...gpTargets.values()];
    const iosList = [...iosTargets.values()];
    syncState.total = gpList.length + iosList.length;
    syncState.done = 0;
    let detailErrors = 0;

    // iOS batch lookup
    const iosCountry = countries[0] || 'us';
    const iosLookedUp = iosList.length ? await lookupAppStoreBatch(iosList.map(x => x.id), iosCountry) : new Map();
    const collectedIos = [];
    for (const target of iosList) {
      const full = iosLookedUp.get(target.id);
      if (full) {
        collectedIos.push({ ...full, kind: target.kind, free_rank: target.free_rank, countries: [...target.countries] });
      } else {
        collectedIos.push({
          store: 'ios', id: target.id, kind: target.kind, title: target.fallback.title, developer: target.fallback.developer,
          genre: target.fallback.genre, icon: target.fallback.icon, url: target.fallback.url, country: target.country,
          released: target.fallback.released, free_rank: target.free_rank, countries: [...target.countries],
        });
      }
      syncState.done++;
    }
    if (iosList.length) result.details.push({ store: 'ios', ok: iosLookedUp.size, asked: iosList.length, failed: iosList.length - iosLookedUp.size });

    // Google Play details (pool of 6)
    const collectedGp = [];
    let gpOk = 0;
    await runPool(gpList, 6, async target => {
      try {
        const d = await fetchGooglePlayDetail(target.id, target.country);
        collectedGp.push({ ...d, kind: target.kind, free_rank: target.free_rank, countries: [...target.countries] });
        gpOk++;
      } catch {
        detailErrors++;
        syncState.errors++;
        collectedGp.push({
          store: 'gp', id: target.id, kind: target.kind, title: target.fallback.title, developer: target.fallback.developer,
          genre: target.fallback.genre, icon: target.fallback.icon, url: target.fallback.url, country: target.country,
          score: target.fallback.score, free_rank: target.free_rank, countries: [...target.countries],
        });
      } finally {
        syncState.done++;
      }
    });
    if (gpList.length) result.details.push({ store: 'gp', ok: gpOk, asked: gpList.length, failed: gpList.length - gpOk });
    recordStep(syncState.phase, syncState.done, syncState.total, detailErrors, t0);

    // STEP 3: Sensor Tower Public Overview Batch (worldwide revenue/downloads + top countries + publisher_country)
    t0 = Date.now();
    syncState.step = 3;
    syncState.phase = 'Lấy ước tính doanh thu/lượt tải & Top quốc gia (Sensor Tower)';
    syncState.total = collectedGp.length + collectedIos.length;
    syncState.done = 0;
    const [stGp, stIos] = await Promise.all([
      collectedGp.length ? fetchSensorTowerBatch('gp', collectedGp.map(a => a.id)) : new Map(),
      collectedIos.length ? fetchSensorTowerBatch('ios', collectedIos.map(a => a.id)) : new Map(),
    ]);
    for (const a of collectedGp) {
      const st = stGp.get(a.id);
      if (st) {
        a.sensortower = st;
        if (st.revenue) a.revenue_month = st.revenue;
        if (st.downloads) a.downloads_month = st.downloads;
        if (st.publisher_country) a.publisher_country = st.publisher_country;
        if (!a.website_url && st.website_url) a.website_url = st.website_url;
      }
      upsertAppRow(a);
      syncState.done++;
    }
    for (const a of collectedIos) {
      const st = stIos.get(a.id);
      if (st) {
        a.sensortower = st;
        if (st.revenue) a.revenue_month = st.revenue;
        if (st.downloads) a.downloads_month = st.downloads;
        if (st.publisher_country) a.publisher_country = st.publisher_country;
        if (!a.website_url && st.website_url) a.website_url = st.website_url;
      }
      upsertAppRow(a);
      syncState.done++;
    }
    result.spy.push({ store: 'gp', task: 'metrics', apps: stGp.size, asked: collectedGp.length });
    result.spy.push({ store: 'ios', task: 'metrics', apps: stIos.size, asked: collectedIos.length });
    recordStep(syncState.phase, syncState.done, syncState.total, 0, t0);

    // STEP 4: Fetch real app-ads.txt for developer domains -> AdMob Publisher IDs & ad networks
    t0 = Date.now();
    syncState.step = 4;
    syncState.phase = 'Đọc app-ads.txt (AdMob & Mạng quảng cáo)';
    const domainApps = new Map();
    for (const a of [...collectedGp, ...collectedIos]) {
      if (!a.website_url) continue;
      try {
        const origin = new URL(a.website_url).origin;
        if (!domainApps.has(origin)) domainApps.set(origin, []);
        domainApps.get(origin).push(a);
      } catch { /* ignore */ }
    }
    const origins = [...domainApps.keys()].slice(0, 45);
    syncState.total = origins.length;
    syncState.done = 0;
    const updAdmob = db.prepare('UPDATE apps SET admob_json = ?, apk_json = ? WHERE store = ? AND id = ?');
    await runPool(origins, 6, async origin => {
      try {
        const parsed = await fetchAppAdsTxt(origin);
        if (parsed) {
          for (const a of domainApps.get(origin)) {
            const admob = parsed.pubs.length ? { pubs: parsed.pubs.map(id => ({ id, owner: a.developer })), peers: [] } : null;
            const apk = parsed.networks.length ? { engine: null, networks: parsed.networks } : null;
            updAdmob.run(admob ? JSON.stringify(admob) : null, apk ? JSON.stringify(apk) : null, a.store, a.id);
          }
        }
      } catch { /* ignore */ }
      finally { syncState.done++; }
    });
    recordStep(syncState.phase, syncState.done, syncState.total, 0, t0);

    // STEPS 5..: every free platform module, one step each
    syncState.step = 4;
    await syncModulePlatforms(wantedPlatforms, result);

    // LAST STEP: Rebuild cross-store pairs, signals, waves, AdMob linked stores, and cross-platform matches
    t0 = Date.now();
    syncState.step++;
    syncState.phase = 'Ghép cặp Store, tính Game nổi bật & liên kết đa nền tảng';
    syncState.total = 4;
    syncState.done = 1;
    rebuildPairsSignalsWavesAndLinks();
    syncState.done = 4;
    recordStep(syncState.phase, 4, 4, 0, t0);

    const finishedAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      startedAt, finishedAt,
      JSON.stringify({ source: 'public', kinds: [doGames && 'game', doApps && 'app'].filter(Boolean), ...Object.fromEntries(freePlatforms().map(p => [p.id, wantedPlatforms.has(p.id)])), stores, countries, depth: limitPerChart }),
      JSON.stringify(result),
      syncState.errors,
      null
    );
  } catch (err) {
    syncState.error = err.message;
    db.prepare(`
      INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(startedAt, new Date().toISOString(), JSON.stringify({ countries, stores }), JSON.stringify(result), syncState.errors + 1, err.message);
  } finally {
    syncState.running = false;
  }
  return syncState;
}

// CLI entry: platform modules must be loaded before any sync touches their tables.
if (process.argv.includes('--free-only') || process.argv.includes('--run')) await loadPlatforms();
if (process.argv.includes('--free-only')) {
  console.log(`Starting free sources sync (${freePlatforms().map(p => p.label).join(', ')})...`);
  const st = await runFreeSourcesSync();
  console.log('Free sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
} else if (process.argv.includes('--run')) {
  const clearMock = process.argv.includes('--clear-mock');
  const countries = (process.argv.find(a => a.startsWith('--countries='))?.split('=')[1] || 'us').split(',');
  console.log(`Starting real sync (countries=${countries.join(',')}, clearMock=${clearMock})...`);
  const st = await runRealSync({ countries, stores: ['gp', 'ios'], limitPerChart: 35, clearMock });
  console.log('Sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
}

