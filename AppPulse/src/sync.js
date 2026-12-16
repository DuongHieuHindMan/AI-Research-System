import { loadEnv } from './auth.js';
import { db, getSetting, parseJson, setSetting } from './db.js';
import { fetchAppStoreChart, lookupAppStoreBatch } from './sources/appstore.js';
import { fetchGooglePlayChart, fetchGooglePlayDetail } from './sources/googleplay.js';
import { fetchAppAdsTxt, fetchSensorTowerBatch } from './sources/estimates.js';
import { fetchAndSaveSpyChart, fetchSpyBatchMetrics, fetchSpyCatalogue, fetchSpyCredits, hasSpyApiKey } from './sources/appstorespy.js';
import { fetchSteamTopGames } from './sources/steam.js';
import { enrichMinigames, fetchMinigameCharts } from './sources/minigames.js';
import { fetchAllWebGames } from './sources/webgames.js';
import { fetchAllConsoleGames } from './sources/console.js';
import { fetchGoogleTrends, fetchYouTubeGaming } from './sources/trends.js';

loadEnv();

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

  // 5. Match Steam, Mini-games & Web Games to mobile counterparts in SQLite
  const steamGames = db.prepare('SELECT id, title FROM steam_games').all();
  const updSteamMobiles = db.prepare('UPDATE steam_games SET mobiles_json = ? WHERE id = ?');
  const mobileByTitle = new Map();
  for (const a of allApps) {
    const nt = normalizeTitle(a.title);
    if (!nt || nt.length < 3) continue;
    if (!mobileByTitle.has(nt)) mobileByTitle.set(nt, []);
    mobileByTitle.get(nt).push(a);
  }
  for (const sg of steamGames) {
    const matched = (mobileByTitle.get(normalizeTitle(sg.title)) ?? []).map(a => ({ store: a.store, id: a.id, title: a.title }));
    if (matched.length) updSteamMobiles.run(JSON.stringify(matched.slice(0, 2)), sg.id);
  }
  const webGames = db.prepare('SELECT id, title FROM web_games').all();
  const updWebMobiles = db.prepare('UPDATE web_games SET mobiles_json = ? WHERE id = ?');
  for (const wg of webGames) {
    const matched = (mobileByTitle.get(normalizeTitle(wg.title)) ?? []).map(a => ({ store: a.store, id: a.id, title: a.title }));
    if (matched.length) updWebMobiles.run(JSON.stringify(matched.slice(0, 2)), wg.id);
  }
  const appByStoreId = new Map(allApps.map(a => [`${a.store}:${a.id}`, a]));
  const miniGames = db.prepare('SELECT platform, id, name, name_en, listings_json FROM minigames').all();
  const updMiniListings = db.prepare('UPDATE minigames SET listings_json = ? WHERE platform = ? AND id = ?');
  for (const mg of miniGames) {
    const existing = parseJson(mg.listings_json, []);
    if (existing.length) {
      let changed = false;
      const refreshed = existing.map(l => {
        const tracked = appByStoreId.get(`${l.store}:${l.id}`);
        if (!tracked) return l;
        const nextRev = Math.max(l.revenue_month ?? 0, tracked.revenue_month ?? 0);
        const nextDl = Math.max(l.downloads_month ?? 0, tracked.downloads_month ?? 0);
        if (!l.tracked || nextRev !== l.revenue_month || nextDl !== l.downloads_month) changed = true;
        return {
          ...l,
          tracked: true,
          released: tracked.released || l.released,
          revenue_month: nextRev,
          downloads_month: nextDl,
        };
      });
      if (changed) updMiniListings.run(JSON.stringify(refreshed), mg.platform, mg.id);
      continue;
    }
    const keys = [normalizeTitle(mg.name), normalizeTitle(mg.name_en)].filter(k => k && k.length >= 2);
    const hits = [];
    for (const k of keys) {
      for (const a of mobileByTitle.get(k) ?? []) {
        if (!hits.some(h => h.store === a.store && h.id === a.id)) {
          hits.push({
            store: a.store, id: a.id, title: a.title, developer: a.developer, icon: a.icon,
            released: a.released, revenue_month: a.revenue_month ?? 0, downloads_month: a.downloads_month ?? 0, tracked: true,
          });
        }
      }
    }
    if (hits.length) updMiniListings.run(JSON.stringify(hits.slice(0, 2)), mg.platform, mg.id);
  }
  db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

export async function syncSteamSource() {
  const today = new Date().toLocaleDateString('en-CA');
  const steamList = await fetchSteamTopGames(100);
  const insSteam = db.prepare(`
    INSERT OR REPLACE INTO steam_games (
      id, title, developer, list_type, capsule, hero, released, price,
      review_summary, review_tone, review_count, tags_json, ccu, owners_est, revenue_est,
      mobiles_json, ranks_json, screenshots_json, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of steamList) {
    insSteam.run(
      s.id, s.title, s.developer, s.list_type, s.capsule, s.hero, s.released, s.price,
      s.review_summary, s.review_tone, s.review_count, JSON.stringify(s.tags), s.ccu, s.owners_est, s.revenue_est,
      '[]', JSON.stringify(s.ranks), JSON.stringify(s.screenshots), s.description
    );
  }
  return { day: today, countries: ['us'], lists: 4, charts: 2, apps: steamList.length, errors: [] };
}

export async function syncMinigamesSource() {
  const { day, games, report } = await fetchMinigameCharts();
  if (games.length) {
    // Clear old mock seeded entries (whose IDs start with wx_ or dy_ and use /icon/local/)
    db.exec("DELETE FROM minigames WHERE icon LIKE '/icon/local/%';");
  }

  // Load existing minigames, tracked mobile apps, and owner unmatches for enrichment
  const existingRows = db.prepare('SELECT * FROM minigames').all();
  const existingByKey = new Map();
  const existingByName = new Map();
  for (const r of existingRows) {
    const parsed = {
      platform: r.platform,
      id: r.id,
      name: r.name,
      name_en: r.name_en,
      first_seen: r.first_seen,
      lists: parseJson(r.lists_json, {}),
      apk: parseJson(r.apk_json, null),
      listings: parseJson(r.listings_json, []),
      ios_detail: parseJson(r.ios_detail_json, null),
    };
    existingByKey.set(`${r.platform}:${r.id}`, parsed);
    existingByName.set(`${r.platform}:${r.name}`, parsed);
  }

  const trackedApps = db.prepare('SELECT store, id, title, developer, icon, url, released, revenue_month, downloads_month, sensortower_json FROM apps').all().map(r => ({
    ...r,
    sensortower: parseJson(r.sensortower_json, null),
  }));

  const pairedIosByGp = new Map(
    db.prepare("SELECT gp_id, ios_id FROM pairs WHERE status = 'paired'").all().map(p => [p.gp_id, p.ios_id])
  );

  const unmatchedSet = new Set(
    db.prepare('SELECT platform, mini_id, store, app_id FROM minigame_unmatches').all()
      .map(r => `${r.platform}:${r.mini_id}:${r.store}:${r.app_id}`)
  );

  await enrichMinigames(games, { trackedApps, pairedIosByGp, existingByKey, unmatchedSet });

  const delObs = db.prepare('DELETE FROM minigames WHERE platform = ? AND id = ?');
  const upsertMini = db.prepare(`
    INSERT OR REPLACE INTO minigames (
      platform, id, name, name_en, publisher, genre, description, icon, first_seen, fresh, rising,
      ranks_json, apk_json, listings_json, lists_json, ios_detail_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const g of games) {
    const key = `${g.platform}:${g.id}`;
    let prev = existingByKey.get(key);
    // Migrate old MomoRank-generated ID for the same game name (e.g. Douyin numeric ID -> Gravity tt... ID)
    if (!prev) {
      const sameName = existingByName.get(`${g.platform}:${g.name}`);
      if (sameName && sameName.id !== g.id) {
        prev = sameName;
        delObs.run(sameName.platform, sameName.id);
      }
    }
    const prevLists = prev?.lists ?? {};
    // Merge historical rank points if this mini-game was seen previously
    for (const [listKey, info] of Object.entries(g.lists)) {
      const oldPoints = prevLists?.[listKey]?.points ?? [];
      if (info.rank != null) {
        const merged = [...oldPoints.filter(p => p.day !== day), { day, rank: info.rank }].slice(-30);
        info.points = merged;
        info.streak = merged.length;
        info.best = Math.min(...merged.map(p => p.rank));
      } else if (oldPoints.length) {
        info.points = oldPoints.slice(-30);
      }
    }
    const finalListings = g.listings?.length ? g.listings : (prev?.listings ?? []);
    const finalIosDetail = g.ios_detail ?? prev?.ios_detail ?? null;
    upsertMini.run(
      g.platform, g.id, g.name, g.name_en || prev?.name_en || null, g.publisher, g.genre, g.description, g.icon,
      prev?.first_seen || g.first_seen, g.fresh ? 1 : 0, g.rising ? 1 : 0,
      JSON.stringify(g.ranks), g.apk ? JSON.stringify(g.apk) : null,
      JSON.stringify(finalListings),
      JSON.stringify(g.lists), finalIosDetail ? JSON.stringify(finalIosDetail) : null
    );
  }
  return { day, count: games.length, report };
}

export async function syncWebGamesSource() {
  const nowIso = new Date().toISOString();
  const { games, report } = await fetchAllWebGames();
  if (games.length) {
    db.exec('DELETE FROM web_games');
    const ins = db.prepare(`
      INSERT OR REPLACE INTO web_games (
        id, source, title, developer, genre, platform, thumbnail, play_url, store_url,
        released, rank, tags_json, screenshots_json, description, mobiles_json, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)
    `);
    for (const g of games) {
      ins.run(
        g.id, g.source, g.title, g.developer, g.genre, g.platform, g.thumbnail, g.play_url, g.store_url,
        g.released, g.rank, JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso
      );
    }
  }
  return { count: games.length, report };
}

export async function syncConsoleSource() {
  const nowIso = new Date().toISOString();
  const { games, report } = await fetchAllConsoleGames();
  if (games.length) {
    const ins = db.prepare(`
      INSERT OR REPLACE INTO console_games (
        platform, id, title, publisher, genre, sub_platforms_json, cover, hero, released,
        price, base_price, discount_pct, currency, score, ratings, rank, chart, store_url,
        tags_json, screenshots_json, description, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    // Refresh platforms that returned results
    const okPlatforms = new Set(games.map(g => g.platform));
    for (const p of okPlatforms) db.prepare('DELETE FROM console_games WHERE platform = ?').run(p);
    for (const g of games) {
      ins.run(
        g.platform, g.id, g.title, g.publisher, g.genre, JSON.stringify(g.sub_platforms), g.cover, g.hero, g.released,
        g.price, g.base_price, g.discount_pct, g.currency, g.score, g.ratings, g.rank, g.chart, g.store_url,
        JSON.stringify(g.tags), JSON.stringify(g.screenshots), g.description, nowIso
      );
    }
  }
  return { count: games.length, report };
}

export async function syncTrendsSource() {
  const nowIso = new Date().toISOString();
  const [gg, yt] = await Promise.all([
    fetchGoogleTrends(['VN', 'US', 'JP', 'KR', 'GB']),
    fetchYouTubeGaming(),
  ]);
  if (gg.rows.length) {
    db.exec('DELETE FROM google_trends');
    const insGg = db.prepare(`
      INSERT OR REPLACE INTO google_trends (
        id, source, geo, keyword, traffic, traffic_num, is_gaming, rank,
        picture, news_title, news_url, news_source, published_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of gg.rows) {
      insGg.run(
        r.id, r.source, r.geo, r.keyword, r.traffic, r.traffic_num, r.is_gaming, r.rank,
        r.picture, r.news_title, r.news_url, r.news_source, r.published_at, nowIso
      );
    }
  }
  if (yt.videos.length) {
    db.exec('DELETE FROM youtube_videos');
    const insYt = db.prepare(`
      INSERT OR REPLACE INTO youtube_videos (
        id, title, channel, category, views_text, views_num, published_text, duration, thumbnail, url, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const v of yt.videos) {
      insYt.run(
        v.id, v.title, v.channel, v.category, v.views_text, v.views_num, v.published_text, v.duration, v.thumbnail, v.url, nowIso
      );
    }
  }
  return { googleCount: gg.rows.length, youtubeCount: yt.videos.length, report: [...gg.report, ...yt.report] };
}

/**
 * Fast sync for the 5 free multi-platform sources (Steam, WeChat/Douyin, Web Game, Console, GG/YouTube).
 */
export async function runFreeSourcesSync({ sources = ['steam', 'mini', 'web', 'console', 'trends'] } = {}) {
  if (syncState.running) return syncState;
  const startedAt = new Date().toISOString();
  const wanted = new Set(sources);
  const stepsList = ['steam', 'mini', 'web', 'console', 'trends'].filter(s => wanted.has(s));
  Object.assign(syncState, { running: true, step: 0, steps: stepsList.length + 1, phase: 'Khởi tạo nguồn miễn phí', done: 0, total: 0, errors: 0, log: [], error: null });
  const result = { charts: [], details: [], steam: null, mini: [], web: [], console: [], trends: [], spy: [] };
  const recordStep = (phase, done, total, errors, t0) => syncState.log.push({ phase, done, total, errors, ms: Date.now() - t0 });

  try {
    let stepNum = 0;
    if (wanted.has('steam')) {
      const t0 = Date.now();
      syncState.step = ++stepNum;
      syncState.phase = 'Đồng bộ Steam (SteamDB · SteamSpy · Steam Charts)';
      syncState.total = 1; syncState.done = 0;
      try {
        result.steam = await syncSteamSource();
        syncState.done = 1;
        recordStep(syncState.phase, result.steam.apps, result.steam.apps, 0, t0);
      } catch (err) {
        syncState.errors++;
        result.steam = { day: new Date().toLocaleDateString('en-CA'), countries: ['us'], lists: 0, charts: 0, apps: 0, errors: [err.message] };
        recordStep(syncState.phase, 0, 1, 1, t0);
      }
    }
    if (wanted.has('mini')) {
      const t0 = Date.now();
      syncState.step = ++stepNum;
      syncState.phase = 'Đồng bộ WeChat · Douyin Mini-games';
      syncState.total = 5; syncState.done = 0;
      try {
        const m = await syncMinigamesSource();
        result.mini = m.report;
        const errs = m.report.filter(x => x.error).length;
        syncState.errors += errs;
        syncState.done = 5;
        recordStep(syncState.phase, m.count, m.count, errs, t0);
      } catch (err) {
        syncState.errors++;
        recordStep(syncState.phase, 0, 5, 1, t0);
      }
    }
    if (wanted.has('web')) {
      const t0 = Date.now();
      syncState.step = ++stepNum;
      syncState.phase = 'Đồng bộ Web Game (GameDistribution · FreeToGame · itch.io)';
      syncState.total = 4; syncState.done = 0;
      try {
        const w = await syncWebGamesSource();
        result.web = w.report;
        const errs = w.report.filter(x => x.error).length;
        syncState.errors += errs;
        syncState.done = 4;
        recordStep(syncState.phase, w.count, w.count, errs, t0);
      } catch (err) {
        syncState.errors++;
        recordStep(syncState.phase, 0, 4, 1, t0);
      }
    }
    if (wanted.has('console')) {
      const t0 = Date.now();
      syncState.step = ++stepNum;
      syncState.phase = 'Đồng bộ Console (PlayStation · Xbox · Nintendo Switch)';
      syncState.total = 3; syncState.done = 0;
      try {
        const c = await syncConsoleSource();
        result.console = c.report;
        const errs = c.report.filter(x => x.error).length;
        syncState.errors += errs;
        syncState.done = 3;
        recordStep(syncState.phase, c.count, c.count, errs, t0);
      } catch (err) {
        syncState.errors++;
        recordStep(syncState.phase, 0, 3, 1, t0);
      }
    }
    if (wanted.has('trends')) {
      const t0 = Date.now();
      syncState.step = ++stepNum;
      syncState.phase = 'Đồng bộ Google Trends & YouTube Gaming Video';
      syncState.total = 2; syncState.done = 0;
      try {
        const tr = await syncTrendsSource();
        result.trends = tr.report;
        const errs = tr.report.filter(x => x.error).length;
        syncState.errors += errs;
        syncState.done = 2;
        recordStep(syncState.phase, tr.googleCount + tr.youtubeCount, tr.googleCount + tr.youtubeCount, errs, t0);
      } catch (err) {
        syncState.errors++;
        recordStep(syncState.phase, 0, 2, 1, t0);
      }
    }
    const t0 = Date.now();
    syncState.step = ++stepNum;
    syncState.phase = 'Cập nhật liên kết đa nền tảng';
    rebuildPairsSignalsWavesAndLinks();
    recordStep(syncState.phase, 1, 1, 0, t0);

    db.prepare('INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error) VALUES (?, ?, ?, ?, ?, ?)').run(
      startedAt, new Date().toISOString(),
      JSON.stringify({
        source: 'public',
        kinds: [],
        mini: wanted.has('mini'),
        steam: wanted.has('steam'),
        web: wanted.has('web'),
        console: wanted.has('console'),
        trends: wanted.has('trends'),
      }),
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
  source = 'spy',
} = {}) {
  if (syncState.running) return syncState;

  const settings = getSetting('sync', { game: true, app: true, mini: true, steam: true, web: true, console: true, trends: true, auto: 'off' });
  const doGames = settings.game !== false;
  const doApps = settings.app !== false;
  const doMini = settings.mini !== false;
  const doSteam = settings.steam !== false;
  const doWeb = settings.web !== false;
  const doConsole = settings.console !== false;
  const doTrends = settings.trends !== false;
  const useSpy = source === 'spy' && hasSpyApiKey();
  const creditsBefore = useSpy ? (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining : null;

  const startedAt = new Date().toISOString();
  const today = new Date().toLocaleDateString('en-CA');
  const totalSteps = useSpy ? 12 : 10;
  Object.assign(syncState, { running: true, step: 0, steps: totalSteps, phase: 'Khởi tạo', done: 0, total: 0, errors: 0, log: [], error: null });

  const result = { charts: [], details: [], steam: null, mini: [], web: [], console: [], trends: [], spy: [] };
  const recordStep = (phase, done, total, errors, t0) => {
    syncState.log.push({ phase, done, total, errors, ms: Date.now() - t0 });
  };

  try {
    if (clearMock) {
      // Remove mock SVG-icon entries so only real store items remain
      db.exec("DELETE FROM apps WHERE icon LIKE '/icon/local/%'; DELETE FROM pairs; DELETE FROM steam_games WHERE capsule LIKE '/media/shot/%';");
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

    // STEP 3: AppstoreSpy (if API key configured) + Sensor Tower Public Overview Batch
    t0 = Date.now();
    syncState.step = 3;
    syncState.phase = useSpy
      ? 'Lấy doanh thu/lượt tải (AppstoreSpy & Sensor Tower)'
      : 'Lấy ước tính doanh thu/lượt tải & Top quốc gia (Sensor Tower)';
    syncState.total = collectedGp.length + collectedIos.length;
    syncState.done = 0;
    const primaryCountry = (countries[0] || 'us').toUpperCase();
    const [stGp, stIos, spyGp, spyIos] = await Promise.all([
      collectedGp.length ? fetchSensorTowerBatch('gp', collectedGp.map(a => a.id)) : new Map(),
      collectedIos.length ? fetchSensorTowerBatch('ios', collectedIos.map(a => a.id)) : new Map(),
      useSpy && collectedGp.length ? fetchSpyBatchMetrics('gp', collectedGp.map(a => a.id), { country: primaryCountry, source: 'sync:metrics' }) : new Map(),
      useSpy && collectedIos.length ? fetchSpyBatchMetrics('ios', collectedIos.map(a => a.id), { country: primaryCountry, source: 'sync:metrics' }) : new Map(),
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
      const sp = spyGp.get(a.id);
      if (sp) {
        a.spy = sp.spy;
        if (sp.revenue_month) a.revenue_month = sp.revenue_month;
        if (sp.revenue_lifetime) a.revenue_lifetime = sp.revenue_lifetime;
        if (sp.downloads_month) a.downloads_month = sp.downloads_month;
        if (sp.downloads_exact != null) a.downloads_exact = sp.downloads_exact;
        if (sp.downloads_lifetime != null) a.downloads_lifetime = sp.downloads_lifetime;
        if (sp.downloads_daily != null) a.downloads_daily = sp.downloads_daily;
        if (!a.website_url && sp.website_url) a.website_url = sp.website_url;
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
      const sp = spyIos.get(a.id);
      if (sp) {
        a.spy = sp.spy;
        if (sp.revenue_month) a.revenue_month = sp.revenue_month;
        if (sp.revenue_lifetime) a.revenue_lifetime = sp.revenue_lifetime;
        if (sp.downloads_month) a.downloads_month = sp.downloads_month;
        if (sp.downloads_lifetime != null) a.downloads_lifetime = sp.downloads_lifetime;
        if (!a.website_url && sp.website_url) a.website_url = sp.website_url;
      }
      upsertAppRow(a);
      syncState.done++;
    }
    result.spy.push({ store: 'gp', task: 'metrics', apps: useSpy ? spyGp.size : stGp.size, asked: collectedGp.length });
    result.spy.push({ store: 'ios', task: 'metrics', apps: useSpy ? spyIos.size : stIos.size, asked: collectedIos.length });
    recordStep(syncState.phase, syncState.done, syncState.total, 0, t0);

    // STEP 3b (AppstoreSpy Catalogue Expansion): pull top revenue, top downloads & recent breakout games/apps (1 credit / 100 apps)
    const catalogueAdded = [];
    if (useSpy) {
      t0 = Date.now();
      syncState.step = 4;
      syncState.phase = 'Mở rộng danh mục game & app từ AppstoreSpy';
      const catRes = await expandSpyCatalogue({
        stores,
        country: primaryCountry,
        doGames,
        doApps,
        onProgress: (done, total) => { syncState.done = done; syncState.total = total; },
      });
      catalogueAdded.push(...catRes.items);
      for (const s of stores) {
        if (catRes.byStore[s] != null) result.spy.push({ store: s, task: 'catalogue', apps: catRes.byStore[s], asked: catRes.byStore[s] });
      }
      recordStep(syncState.phase, catRes.items.length, catRes.items.length, 0, t0);
    }

    // STEP 4: Fetch real app-ads.txt for developer domains -> AdMob Publisher IDs & ad networks
    t0 = Date.now();
    syncState.step = useSpy ? 5 : 4;
    syncState.phase = 'Đọc app-ads.txt (AdMob & Mạng quảng cáo)';
    const domainApps = new Map();
    for (const a of [...collectedGp, ...collectedIos, ...catalogueAdded]) {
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

    // STEP 5: Real Steam Top Games (SteamSpy + Steam Charts API + Steam CDN + SteamDB)
    t0 = Date.now();
    syncState.step = useSpy ? 6 : 5;
    syncState.phase = 'Đồng bộ Steam (SteamDB · SteamSpy · Steam Charts)';
    if (doSteam) {
      try {
        syncState.total = 1;
        syncState.done = 0;
        result.steam = await syncSteamSource();
        syncState.done = 1;
      } catch (err) {
        syncState.errors++;
        result.steam = { day: today, countries: ['us'], lists: 0, charts: 0, apps: 0, errors: [err.message] };
      }
    }
    recordStep(syncState.phase, result.steam?.apps ?? 0, result.steam?.apps ?? 0, result.steam?.errors?.length ?? 0, t0);

    // STEP 6: Real WeChat & Douyin Mini-games (MomoRank + TapTap CN)
    t0 = Date.now();
    syncState.step = useSpy ? 7 : 6;
    syncState.phase = 'Đồng bộ WeChat · Douyin Mini-games';
    let miniDone = 0;
    let miniErr = 0;
    if (doMini) {
      try {
        const m = await syncMinigamesSource();
        result.mini = m.report;
        miniDone = m.count;
        miniErr = m.report.filter(x => x.error).length;
        syncState.errors += miniErr;
      } catch {
        miniErr++;
        syncState.errors++;
      }
    }
    recordStep(syncState.phase, miniDone, miniDone, miniErr, t0);

    // STEP 7: Real Web Games (GameDistribution + FreeToGame + itch.io)
    t0 = Date.now();
    syncState.step = useSpy ? 8 : 7;
    syncState.phase = 'Đồng bộ Web Game (GameDistribution · FreeToGame · itch.io)';
    let webDone = 0;
    let webErr = 0;
    if (doWeb) {
      try {
        const w = await syncWebGamesSource();
        result.web = w.report;
        webDone = w.count;
        webErr = w.report.filter(x => x.error).length;
        syncState.errors += webErr;
      } catch {
        webErr++;
        syncState.errors++;
      }
    }
    recordStep(syncState.phase, webDone, webDone, webErr, t0);

    // STEP 8: Real Console Games (PlayStation + Xbox + Nintendo Switch)
    t0 = Date.now();
    syncState.step = useSpy ? 9 : 8;
    syncState.phase = 'Đồng bộ Console (PlayStation · Xbox · Nintendo Switch)';
    let consoleDone = 0;
    let consoleErr = 0;
    if (doConsole) {
      try {
        const c = await syncConsoleSource();
        result.console = c.report;
        consoleDone = c.count;
        consoleErr = c.report.filter(x => x.error).length;
        syncState.errors += consoleErr;
      } catch {
        consoleErr++;
        syncState.errors++;
      }
    }
    recordStep(syncState.phase, consoleDone, consoleDone, consoleErr, t0);

    // STEP 9: Real Google Trends & YouTube Gaming Videos
    t0 = Date.now();
    syncState.step = useSpy ? 10 : 9;
    syncState.phase = 'Đồng bộ Google Trends & YouTube Gaming Video';
    let trendDone = 0;
    let trendErr = 0;
    if (doTrends) {
      try {
        const tr = await syncTrendsSource();
        result.trends = tr.report;
        trendDone = tr.googleCount + tr.youtubeCount;
        trendErr = tr.report.filter(x => x.error).length;
        syncState.errors += trendErr;
      } catch {
        trendErr++;
        syncState.errors++;
      }
    }
    recordStep(syncState.phase, trendDone, trendDone, trendErr, t0);

    // STEP 10: Rebuild cross-store pairs, signals, waves, AdMob linked stores, and cross-platform matches
    t0 = Date.now();
    syncState.step = useSpy ? 11 : 10;
    syncState.phase = 'Ghép cặp Store, tính Game nổi bật & liên kết đa nền tảng';
    syncState.total = 4;
    syncState.done = 1;
    rebuildPairsSignalsWavesAndLinks();
    syncState.done = 4;
    recordStep(syncState.phase, 4, 4, 0, t0);

    // STEP 11 (AppstoreSpy): Fetch 12-month history + GP daily installs for top games missing charts
    if (useSpy) {
      t0 = Date.now();
      syncState.step = 12;
      syncState.phase = 'Lấy biểu đồ 12 tháng (AppstoreSpy)';
      // Off unless sync settings carry `charts: true`: charts cost credits per game and are fetched when a game is opened.
      const mRes = await syncTopMonthlyCharts({
        limit: settings.charts === true ? 40 : 0,
        dailyLimit: 25,
        onProgress: (done, total) => { syncState.done = done; syncState.total = total; },
      });
      for (const s of ['gp', 'ios']) {
        if (mRes.asked[s]) result.spy.push({ store: s, task: 'monthly', apps: mRes.ok[s], asked: mRes.asked[s] });
      }
      syncState.errors += mRes.errors;
      recordStep(syncState.phase, mRes.ok.gp + mRes.ok.ios, mRes.asked.gp + mRes.asked.ios, mRes.errors, t0);
    }

    const finishedAt = new Date().toISOString();
    if (useSpy) {
      const creditsAfter = (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining;
      if (creditsBefore != null && creditsAfter != null) {
        result.credits = { before: creditsBefore, after: creditsAfter };
      }
    }
    db.prepare(`
      INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      startedAt, finishedAt,
      JSON.stringify({ source: useSpy ? 'spy' : 'public', kinds: [doGames && 'game', doApps && 'app'].filter(Boolean), mini: doMini, steam: doSteam, web: doWeb, console: doConsole, trends: doTrends, stores, countries, depth: limitPerChart }),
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

// ---------- Scheduled syncs: free sources daily, AppstoreSpy every 3 days, 12-month charts monthly ----------
// Free sources (WeChat/Douyin, Steam, web, console, trends) cost nothing. The AppstoreSpy run (~140 credits
// a country) includes them too. The monthly job only refreshes charts older than a month, at most `monthlyLimit` apps.
// Nothing that costs credits runs while the balance is at or below `minReserve`.

const SCHEDULE_DEFAULTS = {
  enabled: true,
  hour: 6,
  spyEveryDays: 3,
  monthlyEveryDays: 30,
  monthlyLimit: 0, // charts are fetched only from their "Xem biểu đồ" button (user, 16/12/2026); above 0 the schedule refreshes that many old ones
  minReserve: 1000,
  countries: ['us'],
  lastFree: null,
  lastSpy: null,
  lastMonthly: null,
};

// The last AppstoreSpy run counts as the start of the weekly cycle, so turning the schedule on spends nothing at once.
function lastSpyRunDay() {
  for (const r of db.prepare('SELECT started_at, options_json FROM sync_runs ORDER BY id DESC LIMIT 50').all()) {
    if (parseJson(r.options_json, {})?.source === 'spy') return new Date(r.started_at).toLocaleDateString('en-CA');
  }
  return null;
}

// First read stores the starting points (last AppstoreSpy run, today for the charts) so the cycles count from them.
export function getScheduleConfig() {
  let saved = getSetting('schedule', null);
  if (!saved) {
    saved = { lastSpy: lastSpyRunDay(), lastMonthly: new Date().toLocaleDateString('en-CA') };
    setSetting('schedule', saved);
  }
  return { ...SCHEDULE_DEFAULTS, ...saved };
}

let scheduling = false;

/** Called every 30 minutes by the server: runs whatever is due, one job after another. Each day is marked before its run so a crash cannot loop. */
export async function runScheduledSyncsIfDue() {
  const cfg = getScheduleConfig();
  const today = new Date().toLocaleDateString('en-CA');
  if (!cfg.enabled || scheduling || syncState.running || new Date().getHours() < cfg.hour) return null;

  const daysAgo = day => (day ? Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000) : Infinity);
  const spyDue = hasSpyApiKey() && daysAgo(cfg.lastSpy) >= cfg.spyEveryDays;
  const monthlyDue = hasSpyApiKey() && cfg.monthlyLimit > 0 && daysAgo(cfg.lastMonthly) >= cfg.monthlyEveryDays;
  const freeDue = cfg.lastFree !== today;
  if (!spyDue && !monthlyDue && !freeDue) return null;

  scheduling = true;
  const save = patch => setSetting('schedule', { ...getScheduleConfig(), ...patch });
  const out = { at: new Date().toISOString() };
  try {
    out.credits = spyDue || monthlyDue
      ? (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining
      : null;
    const creditsOk = out.credits == null || out.credits > cfg.minReserve;
    if ((spyDue || monthlyDue) && !creditsOk) out.skipped = `credits ${out.credits} <= reserve ${cfg.minReserve}`;

    if (spyDue && creditsOk) {
      save({ lastSpy: today, lastFree: today });
      const st = await runRealSync({ countries: cfg.countries, stores: ['gp', 'ios'], limitPerChart: 35, source: 'spy' });
      out.spy = { errors: st.errors, error: st.error };
    } else if (freeDue) {
      save({ lastFree: today });
      const st = await runFreeSourcesSync();
      out.free = { errors: st.errors, error: st.error };
    }

    if (monthlyDue && creditsOk) {
      save({ lastMonthly: today });
      const staleBefore = new Date(Date.now() - cfg.monthlyEveryDays * 86_400_000).toISOString();
      const res = await syncTopMonthlyCharts({ limit: cfg.monthlyLimit, dailyLimit: 0, staleBefore });
      out.monthly = { ok: res.ok, asked: res.asked, errors: res.errors };
    }

    save({ last: out });
    console.log('Scheduled sync:', JSON.stringify(out));
    return out;
  } catch (err) {
    console.error('Scheduled sync failed:', err.message);
    save({ last: { ...out, error: err.message } });
    return null;
  } finally {
    scheduling = false;
  }
}

export async function expandSpyCatalogue({
  stores = ['gp', 'ios'],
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
  const byStore = {};
  for (const s of stores) byStore[s] = 0;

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

  const items = [...seen.values()];
  db.exec('BEGIN');
  try {
    for (const a of items) {
      upsertAppRow(a);
      byStore[a.store] = (byStore[a.store] ?? 0) + 1;
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  return { items, byStore };
}

export async function runSpyCatalogueSync({ stores = ['gp', 'ios'], country = 'US', doGames = true, doApps = true } = {}) {
  const startedAt = new Date().toISOString();
  const creditsBefore = (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining;
  const { items, byStore } = await expandSpyCatalogue({ stores, country, doGames, doApps });
  rebuildPairsSignalsWavesAndLinks();
  const creditsAfter = (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining;
  const result = {
    charts: [],
    details: [],
    spy: stores.map(s => ({ store: s, task: 'catalogue', apps: byStore[s] ?? 0, asked: byStore[s] ?? 0 })),
    credits: creditsBefore != null && creditsAfter != null ? { before: creditsBefore, after: creditsAfter } : undefined,
  };
  db.prepare('INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error) VALUES (?, ?, ?, ?, ?, ?)').run(
    startedAt, new Date().toISOString(),
    JSON.stringify({ source: 'spy', kinds: [doGames && 'game', doApps && 'app'].filter(Boolean), stores, countries: [country.toLowerCase()] }),
    JSON.stringify(result), 0, null
  );
  return { total: items.length, byStore, credits: result.credits };
}

if (process.argv.includes('--spy-catalogue')) {
  console.log('Starting AppstoreSpy catalogue expansion (GP + iOS games & apps)...');
  const res = await runSpyCatalogueSync();
  console.log('Catalogue sync finished:', JSON.stringify(res, null, 2));
} else if (process.argv.includes('--refresh-daily')) {
  const cfg = getDailyRefreshConfig();
  console.log(`Refreshing daily installs (up to ${cfg.limit} games, keeping ${cfg.minReserve} credits)...`);
  console.log(JSON.stringify(await refreshDailyInstalls({ limit: cfg.limit, minReserve: cfg.minReserve })));
} else if (process.argv.includes('--free-only')) {
  console.log('Starting free multi-platform sources sync (Steam, WeChat/Douyin, Web Game, Console, GG/YouTube)...');
  const st = await runFreeSourcesSync();
  console.log('Free sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
} else if (process.argv.includes('--run')) {
  const clearMock = process.argv.includes('--clear-mock');
  const countries = (process.argv.find(a => a.startsWith('--countries='))?.split('=')[1] || 'us').split(',');
  console.log(`Starting real sync (countries=${countries.join(',')}, clearMock=${clearMock})...`);
  const st = await runRealSync({ countries, stores: ['gp', 'ios'], limitPerChart: 35, clearMock });
  console.log('Sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
}

