// Mobile sync (moved from src/sync.js + server.js): store charts and details, estimate providers, row writers,
// and the rebuild of pairs, signals, waves and linked stores.
// AppstoreSpy (paid, optional) is an estimate provider for the figures of the apps a sync collects (./estimates/appstorespy.js).
// Its other three jobs do not fit that contract and live here: the catalogue expansion creates rows, the 12-month charts
// need the pairs and signals of the rebuild (sync.finish hook), and the credit balance brackets the whole run.
import { db, getSetting, parseJson, setSetting } from '../../db.js';
import { platforms } from '../../core/registry.js';
import { fetchAppStoreChart, lookupAppStoreBatch } from './lib/appstore.js';
import { fetchAndSaveSpyChart, fetchSpyCatalogue, fetchSpyCredits, fetchSpyDaily, fetchSpyMonthly, hasSpyApiKey, spyEnabled } from './lib/appstorespy.js';
import { fetchGooglePlayChart, fetchGooglePlayDetail } from './lib/googleplay.js';
import { fetchEstimates, saveEstimates } from './estimates.js';
import { getAppDetail } from './repo.js';
import { appKey, runPool, STORES } from './util.js';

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
  const existing = db.prepare('SELECT store, id, countries_json, spy_json, sensortower_json, appmagic_json, enrich_json, meta_ads_json, apple_ads_json, admob_json, apk_json, monthly_json FROM apps WHERE store = ? AND id = ?').get(a.store, a.id);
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
  const prevSpy = parseJson(existing?.spy_json, null);
  const incomingSpy = a.spy ?? null;

  const revMonth = incomingSpy?.revenue_month ?? a.revenue_month ?? st?.revenue ?? 0;
  const revLifetime = incomingSpy?.revenue_lifetime ?? a.revenue_lifetime ?? prevSpy?.revenue_lifetime ?? 0;
  const dlMonth = incomingSpy?.downloads_month ?? a.downloads_month ?? st?.downloads ?? 0;
  const dlExact = incomingSpy?.downloads_exact ?? a.downloads_exact ?? prevSpy?.downloads_exact ?? null;
  const dlLifetime = incomingSpy?.downloads_lifetime ?? a.downloads_lifetime ?? a.installs ?? prevSpy?.downloads_lifetime ?? null;
  const dlDaily = incomingSpy?.downloads_daily ?? a.downloads_daily ?? prevSpy?.downloads_daily ?? null;
  const spy = {
    ...(prevSpy ?? {}),
    ...(incomingSpy ?? {}),
    revenue_month: revMonth || null,
    downloads_month: dlMonth || null,
    revenue_lifetime: revLifetime || null,
    downloads_exact: dlExact,
    downloads_lifetime: dlLifetime,
    downloads_daily: dlDaily,
    released: incomingSpy?.released ?? a.released ?? prevSpy?.released ?? null,
    size: incomingSpy?.size ?? prevSpy?.size ?? null,
    ads: incomingSpy?.ads ?? prevSpy?.ads ?? null,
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
      revenue_lifetime = CASE WHEN excluded.revenue_lifetime > 0 THEN excluded.revenue_lifetime ELSE apps.revenue_lifetime END,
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
    a.installs ?? null, a.installs_text ?? null, dlExact, dlLifetime, dlDaily,
    dlMonth, revMonth, revLifetime, a.free_rank ?? null, null, null,
    monthly ? JSON.stringify(monthly) : null, JSON.stringify({ ...(a.detail ?? {}), websiteUrl: a.website_url || st?.website_url || a.detail?.websiteUrl || null }),
    JSON.stringify(spy), admob ? JSON.stringify(admob) : null, apk ? JSON.stringify(apk) : null,
    st ? JSON.stringify(st) : null, am ? JSON.stringify(am) : null, enrich ? JSON.stringify(enrich) : null,
    metaAds ? JSON.stringify(metaAds) : null, appleAds ? JSON.stringify(appleAds) : null,
    JSON.stringify([...countries]), existing ? 0 : 1, existing ? 0 : 1, (revMonth > 0 || dlMonth > 0) ? 1 : 0,
    null, 0, existing ? 0 : 1, null, isCjk(a.title) || ['cn', 'tw', 'jp', 'kr'].includes((a.publisher_country || '').toLowerCase()) ? 1 : 0
  );
}

export function rebuildPairsSignalsWavesAndLinks() {
  db.exec('BEGIN');
  try {
  // 1. Auto-pair GP <-> iOS by normalized title (+ developer check) on active/top cohort (1M-row safe)
  const gpApps = db.prepare(`
    SELECT id, title, developer, kind FROM apps
    WHERE store = 'gp' AND (revenue_month >= 500 OR downloads_month >= 5000 OR free_rank IS NOT NULL)
    ORDER BY revenue_month DESC, downloads_month DESC LIMIT 60000
  `).all();
  const iosApps = db.prepare(`
    SELECT id, title, developer, kind FROM apps
    WHERE store = 'ios' AND (revenue_month >= 500 OR downloads_month >= 5000 OR free_rank IS NOT NULL)
    ORDER BY revenue_month DESC, downloads_month DESC LIMIT 60000
  `).all();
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

  // 2. Signals (Game nổi bật & App nổi bật) computed directly in SQL (handles 1M+ rows in ~200ms)
  const day540 = new Date(Date.now() - 540 * 86_400_000).toISOString().slice(0, 10);
  const day180 = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const day90 = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);

  db.prepare(`
    UPDATE apps SET
      signal_kind = CASE
        WHEN released IS NOT NULL AND released >= ? AND (
          (kind = 'game' AND (COALESCE(revenue_month, 0) >= 30000 OR COALESCE(downloads_month, 0) >= 500000))
          OR (kind = 'app' AND (COALESCE(revenue_month, 0) >= 20000 OR COALESCE(downloads_month, 0) >= 200000))
        ) THEN
          CASE
            WHEN released >= ? THEN 'launch'
            WHEN kind = 'app' THEN 'launch'
            WHEN COALESCE(revenue_month, 0) >= 1000000 OR COALESCE(downloads_month, 0) >= 1000000 THEN 'growth'
            ELSE 'steady'
          END
        ELSE NULL
      END,
      signal_iaa = CASE
        WHEN (kind = 'game' AND COALESCE(downloads_month, 0) >= 500000 AND COALESCE(revenue_month, 0) < 30000)
          OR (kind = 'app' AND COALESCE(downloads_month, 0) >= 200000 AND COALESCE(revenue_month, 0) < 20000)
        THEN 1 ELSE 0
      END,
      signal_fresh = CASE WHEN released IS NOT NULL AND released >= ? THEN 1 ELSE 0 END,
      wave_index = NULL
    WHERE signal_kind IS NOT NULL
      OR wave_index IS NOT NULL
      OR (released IS NOT NULL AND released >= ? AND (COALESCE(revenue_month, 0) >= 20000 OR COALESCE(downloads_month, 0) >= 200000))
  `).run(day540, day180, day90, day540);

  // Top active cohort for Waves, AdMob Linked Stores, and cross-platform matching (keeps RAM tiny on 1M+ rows)
  const allApps = db.prepare(`
    SELECT store, id, kind, title, developer, released, revenue_month, downloads_month, detail_json, admob_json, icon
    FROM apps
    WHERE revenue_month >= 5000 OR downloads_month >= 50000 OR admob_json IS NOT NULL
    ORDER BY revenue_month DESC, downloads_month DESC
    LIMIT 25000
  `).all();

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
  db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

const spyCredits = async () => (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining;
// Credit balance when the sync in flight started (one sync at a time: the app-level syncState.running).
let creditsBefore = null;

/**
 * Custom sync of the mobile stores (sync.run hook): charts, details, then every sync-time estimate provider.
 * ctx: see "Hợp đồng nền tảng" in docs/PLAN-platform-modules.md.
 */
export async function runStoreSync({ options, settings, state, result, record, logStep }) {
  const { countries = ['us'], stores = STORES, limitPerChart = 30 } = options;
  const doGames = settings.game !== false;
  const doApps = settings.app !== false;
  Object.assign(record, { kinds: [doGames && 'game', doApps && 'app'].filter(Boolean), stores, countries, depth: limitPerChart });
  const useSpy = spyEnabled(options);
  const primaryCountry = (countries[0] || 'us').toUpperCase();
  creditsBefore = useSpy ? await spyCredits() : null;
  if (useSpy) record.source = 'spy'; // sync_runs.options_json: 'public' unless the paid source ran

  // STEP 1: Fetch Store Charts (App Store & Google Play)
  let t0 = Date.now();
  state.step++;
  state.phase = 'Tải bảng xếp hạng Google Play & App Store';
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
  state.total = chartJobs.length;
  state.done = 0;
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
      state.errors++;
      result.charts.push({ store: job.store, country: job.country, ok: 0, failed: 1 });
    } finally {
      state.done++;
    }
  });
  logStep(state.phase, state.done, state.total, chartErrors, t0);

  // STEP 2: Fetch Full Details (iTunes Batch Lookup + Google Play Details)
  t0 = Date.now();
  state.step++;
  state.phase = 'Tải chi tiết, icon thật & screenshot từ Store';
  const gpList = [...gpTargets.values()];
  const iosList = [...iosTargets.values()];
  state.total = gpList.length + iosList.length;
  state.done = 0;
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
    state.done++;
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
      state.errors++;
      collectedGp.push({
        store: 'gp', id: target.id, kind: target.kind, title: target.fallback.title, developer: target.fallback.developer,
        genre: target.fallback.genre, icon: target.fallback.icon, url: target.fallback.url, country: target.country,
        score: target.fallback.score, free_rank: target.free_rank, countries: [...target.countries],
      });
    } finally {
      state.done++;
    }
  });
  if (gpList.length) result.details.push({ store: 'gp', ok: gpOk, asked: gpList.length, failed: gpList.length - gpOk });
  logStep(state.phase, state.done, state.total, detailErrors, t0);

  // AppstoreSpy catalogue (when it is on): top revenue, top downloads and recent breakout games/apps, 1 credit / 100 apps.
  async function catalogueStep() {
    const t = Date.now();
    state.step++;
    state.phase = 'Mở rộng danh mục game & app từ AppstoreSpy';
    const items = await fetchSpyCatalogueItems({
      stores, country: primaryCountry, doGames, doApps,
      onProgress: (done, total) => { state.done = done; state.total = total; },
    });
    for (const store of stores) {
      const n = items.filter(a => a.store === store).length;
      result.spy.push({ store, task: 'catalogue', apps: n, asked: n });
    }
    logStep(state.phase, items.length, items.length, 0, t);
    return items;
  }

  // One step per estimate provider, then the rows, then what the providers found for them.
  const apps = [...collectedGp, ...collectedIos];
  await estimateAndSave(apps, {
    progress: state,
    ctx: { options, country: primaryCountry },
    before(prov) {
      t0 = Date.now();
      state.step++;
      state.phase = prov.phase ?? `Lấy dữ liệu ${prov.label}`;
      state.total = apps.length;
      state.done = 0;
    },
    async after(prov, found, error) {
      if (!state.done) state.done = state.total; // a provider that reports no progress finishes in one go
      if (error) state.errors++;
      if (prov.task) {
        // One pair of lines per task: a later provider's count replaces an earlier one's (the paid figures, Sensor Tower's).
        result.spy = result.spy.filter(l => l.task !== prov.task);
        for (const store of STORES) {
          result.spy.push({ store, task: prov.task, apps: [...found.keys()].filter(k => k.startsWith(`${store}:`)).length, asked: apps.filter(a => a.store === store).length });
        }
      }
      logStep(state.phase, state.done, state.total, error ? 1 : 0, t0);
      // The catalogue comes right after the paid figures: the providers after it (app-ads.txt) get its apps too, the rows
      // are written after the chart apps' (a game in both keeps the catalogue's fields, as before the split), and its
      // figures reach game_metrics through this provider's answer.
      if (useSpy && prov.id === 'appstorespy') {
        const items = await catalogueStep();
        apps.push(...items);
        for (const it of items) if (!found.has(appKey(it))) found.set(appKey(it), it);
      }
    },
  });
}

/**
 * sync.finish hook, after every platform's afterSync: the 12-month charts need the pairs and signals just rebuilt.
 * Then the credits the whole run cost go into sync_runs.result_json.
 */
export async function finishStoreSync({ options, settings = {}, state, result, logStep }) {
  if (!spyEnabled(options)) return;
  const t0 = Date.now();
  state.step++;
  state.phase = 'Lấy biểu đồ 12 tháng (AppstoreSpy)';
  // Off unless sync settings carry `charts: true`: charts cost credits per game and are fetched when a game is opened.
  const mRes = await syncTopMonthlyCharts({
    limit: settings.charts === true ? 40 : 0,
    dailyLimit: 25,
    onProgress: (done, total) => { state.done = done; state.total = total; },
  });
  for (const s of STORES) {
    if (mRes.asked[s]) result.spy.push({ store: s, task: 'monthly', apps: mRes.ok[s], asked: mRes.asked[s] });
  }
  state.errors += mRes.errors;
  logStep(state.phase, mRes.ok.gp + mRes.ok.ios, mRes.asked.gp + mRes.asked.ios, mRes.errors, t0);

  const creditsAfter = await spyCredits();
  if (creditsBefore != null && creditsAfter != null) result.credits = { before: creditsBefore, after: creditsAfter };
}

/** 12-month history (+ Google Play daily installs) for the top games that have no chart yet. */
export async function syncTopMonthlyCharts({
  limit = 60,
  dailyLimit = 40,
  concurrency = 2,
  source = 'sync:monthly',
  onProgress = null,
  staleBefore = null, // ISO time: refresh only charts fetched before it (the monthly schedule), instead of fetching missing ones
} = {}) {
  const ok = { gp: 0, ios: 0 };
  const asked = { gp: 0, ios: 0 };
  let errors = 0;
  if (!hasSpyApiKey()) return { ok, asked, errors };

  const chartCond = staleBefore
    ? `monthly_json IS NOT NULL AND json_extract(monthly_json, '$.fetchedAt') < '${new Date(staleBefore).toISOString()}'`
    : 'monthly_json IS NULL';

  // Prioritize top revenue / signal listings, plus their paired siblings so dual rows render completely.
  const candidates = db.prepare(`
    SELECT store, id, downloads_daily FROM apps
    WHERE ${chartCond}
      AND (revenue_month > 0 OR downloads_month >= 50000)
    ORDER BY (signal_kind IS NOT NULL) DESC, revenue_month DESC, downloads_month DESC
    LIMIT ?
  `).all(limit);

  const byKey = new Map();
  for (const r of candidates) byKey.set(`${r.store}:${r.id}`, r);
  const gpIds = candidates.filter(r => r.store === 'gp').map(r => r.id);
  if (gpIds.length) {
    const ph = gpIds.map(() => '?').join(',');
    const pairs = db.prepare(`SELECT ios_id FROM pairs WHERE status = 'paired' AND gp_id IN (${ph})`).all(...gpIds);
    const iosIds = pairs.map(p => p.ios_id).filter(id => !byKey.has(`ios:${id}`));
    if (iosIds.length) {
      const iph = iosIds.map(() => '?').join(',');
      for (const r of db.prepare(`SELECT store, id, downloads_daily FROM apps WHERE store = 'ios' AND id IN (${iph}) AND ${chartCond}`).all(...iosIds)) {
        byKey.set(`${r.store}:${r.id}`, r);
      }
    }
  }

  const targets = [...byKey.values()];
  let done = 0;
  let dailyBooked = 0;
  let stopEarly = false;

  await runPool(targets, concurrency, async item => {
    if (stopEarly) {
      done++;
      onProgress?.(done, targets.length);
      return;
    }
    asked[item.store] = (asked[item.store] ?? 0) + 1;
    const includeDaily = item.store === 'gp' && (item.downloads_daily ?? 0) > 0 && dailyBooked < dailyLimit;
    if (includeDaily) dailyBooked++;
    try {
      await fetchAndSaveSpyChart(item.store, item.id, { includeDaily, source });
      ok[item.store] = (ok[item.store] ?? 0) + 1;
    } catch (err) {
      errors++;
      if (err.status === 402 || err.status === 403) stopEarly = true;
    } finally {
      done++;
      onProgress?.(done, targets.length);
    }
  });

  return { ok, asked, errors };
}

/** The AppstoreSpy catalogue, deduplicated. Fetches only: the caller writes the rows (upsertAppRow). */
// ---------- Daily installs: refreshed once a day, never on a page view ----------

const DAILY_COST = 3; // AppstoreSpy charges 3 credits per Google Play installs_daily call
const DAILY_REFRESH_DEFAULTS = { enabled: false, limit: 40, minReserve: 1000, hour: 6, lastRun: null };
export const getDailyRefreshConfig = () => ({ ...DAILY_REFRESH_DEFAULTS, ...getSetting('daily_refresh', {}) });

/**
 * Re-fetches the daily installs of Google Play games that already have them, the stalest first, at most `limit` games
 * and never below `minReserve` credits. Only the daily series is asked for (3 credits a game); the 12 months stay as they are.
 */
export async function refreshDailyInstalls({ limit = 40, minReserve = 1000, concurrency = 2, source = 'sync:daily' } = {}) {
  const out = { asked: 0, ok: 0, errors: 0, skipped: null };
  if (!hasSpyApiKey()) return { ...out, skipped: 'no-key' };

  const { remaining } = await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }));
  let cap = limit;
  if (remaining != null) cap = Math.min(limit, Math.floor((remaining - minReserve) / DAILY_COST));
  if (cap <= 0) return { ...out, skipped: `credits ${remaining} <= reserve ${minReserve}` };

  const rows = db.prepare(`
    SELECT store, id, monthly_json FROM apps
    WHERE store = 'gp' AND json_extract(monthly_json, '$.daily') IS NOT NULL
    ORDER BY revenue_month DESC, downloads_month DESC
  `).all();
  const dayMs = 20 * 3_600_000; // a game fetched in the last 20 hours is up to date for today
  const stale = [];
  for (const r of rows) {
    const m = parseJson(r.monthly_json, null);
    const at = Date.parse(m?.dailyFetchedAt ?? m?.fetchedAt ?? '') || 0;
    if (Date.now() - at >= dayMs) stale.push({ store: r.store, id: r.id, at });
  }
  stale.sort((a, b) => a.at - b.at); // never-refreshed first, so every game comes round in turn
  const targets = stale.slice(0, cap);

  let stop = false;
  await runPool(targets, concurrency, async item => {
    if (stop) return;
    out.asked++;
    try {
      await fetchAndSaveSpyChart(item.store, item.id, { includeDaily: true, refreshDaily: true, source });
      out.ok++;
    } catch (err) {
      out.errors++;
      if (err.status === 402 || err.status === 403) stop = true;
    }
  });
  return out;
}

let dailyRefreshing = false;

/** Runs the daily refresh if it is on, past its hour and not yet run today; the day is marked first so a crash cannot loop. */
export async function runDailyRefreshIfDue() {
  const cfg = getDailyRefreshConfig();
  const today = new Date().toLocaleDateString('en-CA');
  if (!cfg.enabled || dailyRefreshing || cfg.lastRun === today || new Date().getHours() < cfg.hour) return null;
  if (!hasSpyApiKey()) return null;
  dailyRefreshing = true;
  try {
    setSetting('daily_refresh', { ...cfg, lastRun: today });
    const res = await refreshDailyInstalls({ limit: cfg.limit, minReserve: cfg.minReserve });
    setSetting('daily_refresh', { ...cfg, lastRun: today, last: { at: new Date().toISOString(), ...res } });
    console.log('Daily installs refresh:', JSON.stringify(res));
    return res;
  } catch (err) {
    console.error('Daily installs refresh failed:', err.message);
    return null;
  } finally {
    dailyRefreshing = false;
  }
}

export async function fetchSpyCatalogueItems({
  stores = STORES,
  country = 'US',
  doGames = true,
  doApps = true,
  onProgress = null,
} = {}) {
  const release18m = new Date(Date.now() - 548 * 86_400_000).toISOString().slice(0, 10);
  const jobs = [];
  for (const store of stores) {
    if (doGames) {
      jobs.push({ store, kind: 'game', sort: '-revenue_month', pages: 3, limit: 100 });
      jobs.push({ store, kind: 'game', sort: '-downloads_month', pages: 2, limit: 100 });
      jobs.push({ store, kind: 'game', sort: '-downloads_month', pages: 2, limit: 100, releaseFrom: release18m });
      jobs.push({ store, kind: 'game', sort: '-revenue_month', pages: 2, limit: 100, releaseFrom: release18m });
    }
    if (doApps) {
      jobs.push({ store, kind: 'app', sort: '-revenue_month', pages: 1, limit: 100 });
      jobs.push({ store, kind: 'app', sort: '-downloads_month', pages: 1, limit: 100 });
    }
  }

  let done = 0;
  const seen = new Map();
  await runPool(jobs, 3, async job => {
    const rows = await fetchSpyCatalogue(job.store, {
      kind: job.kind,
      country,
      limit: job.limit,
      pages: job.pages,
      sort: job.sort,
      releaseFrom: job.releaseFrom || null,
      source: 'sync:catalogue',
    });
    for (const r of rows) {
      const k = `${r.store}:${r.id}`;
      if (!seen.has(k)) seen.set(k, r);
    }
    done++;
    onProgress?.(done, jobs.length);
  });
  return [...seen.values()];
}

/** `node src/sync.js --spy-catalogue` (the module's cli hook): the catalogue expansion alone, as its own sync_runs entry. */
export async function runSpyCatalogueSync({ stores = STORES, country = 'US', doGames = true, doApps = true } = {}) {
  const startedAt = new Date().toISOString();
  const before = await spyCredits();
  const items = await fetchSpyCatalogueItems({ stores, country, doGames, doApps });
  db.exec('BEGIN');
  try {
    for (const a of items) upsertAppRow(a);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  rebuildPairsSignalsWavesAndLinks();
  const after = await spyCredits();
  const byStore = Object.fromEntries(stores.map(s => [s, items.filter(a => a.store === s).length]));
  const result = {
    charts: [],
    details: [],
    spy: stores.map(s => ({ store: s, task: 'catalogue', apps: byStore[s], asked: byStore[s] })),
    credits: before != null && after != null ? { before, after } : undefined,
  };
  db.prepare('INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error) VALUES (?, ?, ?, ?, ?, ?)').run(
    startedAt, new Date().toISOString(),
    JSON.stringify({ source: 'spy', kinds: [doGames && 'game', doApps && 'app'].filter(Boolean), stores, countries: [country.toLowerCase()] }),
    JSON.stringify(result), 0, null
  );
  return { total: items.length, byStore, credits: result.credits };
}

/** Estimates, then the rows (`write` per app), then the providers' columns and game_metrics. hooks: see fetchEstimates. */
export async function estimateAndSave(apps, { write = upsertAppRow, ...hooks } = {}) {
  const answers = await fetchEstimates(apps, hooks);
  for (const a of apps) write(a);
  saveEstimates(answers, apps);
}

/**
 * Tracks (or refreshes) one store app right now: store detail, estimate providers, then the same rebuild a sync ends with.
 * `admin` and `source` ('import' | 'refresh') label the credits a paid provider spends on it (credit_log).
 */
export async function importRealApp(store, id, country = 'us', { admin = null, source = 'import' } = {}) {
  let detail;
  if (store === 'gp') {
    detail = await fetchGooglePlayDetail(id, country);
  } else {
    const map = await lookupAppStoreBatch([id], country);
    detail = map.get(String(id));
    if (!detail) throw new Error('Không tìm thấy game trên App Store');
  }
  const app = { ...detail, store, id: String(id) };
  await estimateAndSave([app], { ctx: { country, source, admin }, write: a => replaceAppRow(a, country) });

  // A game with no 12-month history yet gets it bought once, with the Google Play daily installs when it has any.
  const prevMonthly = parseJson(db.prepare('SELECT monthly_json FROM apps WHERE store = ? AND id = ?').get(store, app.id)?.monthly_json, null);
  if (hasSpyApiKey() && !prevMonthly?.months && (source === 'import' || source === 'refresh')) {
    const [fetchedMonthly, fetchedDaily] = await Promise.all([
      fetchSpyMonthly(store, id, { source, admin }).catch(() => null),
      store === 'gp' && (app.downloads_daily ?? 0) > 0
        ? fetchSpyDaily(id, { source, admin }).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (fetchedMonthly || fetchedDaily) {
      const monthly = {
        ...(prevMonthly ?? {}),
        fetchedAt: fetchedMonthly?.fetchedAt ?? fetchedDaily?.fetchedAt ?? new Date().toISOString(),
        ...(fetchedMonthly ? { months: fetchedMonthly.months } : {}),
        ...(fetchedDaily ? { daily: fetchedDaily.daily } : {}),
      };
      db.prepare('UPDATE apps SET monthly_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(monthly), store, app.id);
    }
  }

  rebuildPairsSignalsWavesAndLinks();
  return getAppDetail(store, String(id));
}

// Unlike upsertAppRow this replaces the whole row, keeping only its 12-month history and the paid figures it already
// had; admob/apk are filled afterwards by their provider. The providers' apply() left their answers on `detail`.
function replaceAppRow(detail, country) {
  const { store, id } = detail;
  const st = detail.sensortower ?? null;
  const sp = detail.appstorespy ?? null;
  const existing = db.prepare('SELECT monthly_json, spy_json FROM apps WHERE store = ? AND id = ?').get(store, id);
  const prevSpy = parseJson(existing?.spy_json, null);
  const website = detail.website_url || null;
  const rev = sp?.revenue_month || st?.revenue || 0;
  const revLifetime = sp?.revenue_lifetime || prevSpy?.revenue_lifetime || 0;
  const dl = sp?.downloads_month || st?.downloads || 0;
  const dlExact = sp?.downloads_exact ?? detail.downloads_exact ?? prevSpy?.downloads_exact ?? null;
  const dlLifetime = sp?.downloads_lifetime ?? detail.downloads_lifetime ?? detail.installs ?? prevSpy?.downloads_lifetime ?? null;
  const dlDaily = sp?.downloads_daily ?? detail.downloads_daily ?? prevSpy?.downloads_daily ?? null;
  const spy = {
    ...(prevSpy ?? {}),
    ...(sp?.spy ?? {}),
    revenue_month: rev || null,
    downloads_month: dl || null,
    revenue_lifetime: revLifetime || null,
    downloads_exact: dlExact,
    downloads_lifetime: dlLifetime,
    downloads_daily: dlDaily,
    released: sp?.released ?? detail.released ?? prevSpy?.released ?? null,
    size: sp?.spy?.size ?? prevSpy?.size ?? null,
    ads: sp?.spy?.ads ?? prevSpy?.ads ?? null,
  };

  db.prepare(`
    INSERT OR REPLACE INTO apps (
      store, id, kind, title, developer, developer_id, publisher_country, genre,
      categories_json, taxonomy_json, tags_json, icon, url, bundle_id, country,
      released, updated, version, score, ratings, ratings_per_day, ratings_method,
      reviews, price, offers_iap, iap_range, ad_supported, content_rating,
      installs, installs_text, downloads_exact, downloads_lifetime, downloads_daily,
      downloads_month, revenue_month, revenue_lifetime, monthly_json, detail_json, spy_json,
      sensortower_json, countries_json, fresh, fresh_latest, has_this_month
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, '{}', '[]', ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, 1, 1, ?
    )
  `).run(
    store, id, detail.kind || 'game', detail.title, detail.developer || '', detail.developer_id || null, st?.publisher_country || null, detail.genre || 'Other',
    JSON.stringify(detail.categories ?? []), detail.icon || sp?.icon || st?.icon_url || '', detail.url || '', detail.bundle_id || id, country,
    detail.released || st?.release_date || sp?.released || null, detail.updated || st?.updated_date || sp?.updated || null, detail.version || sp?.version || null,
    detail.score ?? st?.rating ?? sp?.score ?? null, detail.ratings ?? st?.rating_count ?? sp?.ratings ?? null, detail.ratings_per_day ?? null, detail.ratings_method ?? null,
    detail.reviews ?? sp?.reviews ?? null, detail.price ?? 0, detail.offers_iap ? 1 : 0, detail.iap_range ?? null, detail.ad_supported ? 1 : 0, detail.content_rating ?? null,
    detail.installs ?? null, detail.installs_text ?? null, dlExact, dlLifetime, dlDaily,
    dl, rev, revLifetime, existing?.monthly_json ?? null, JSON.stringify({ ...(detail.detail ?? {}), websiteUrl: website }), JSON.stringify(spy),
    st ? JSON.stringify(st) : null,
    JSON.stringify([country]), (rev > 0 || dl > 0) ? 1 : 0
  );
}
