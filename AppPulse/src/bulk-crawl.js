// Full resumable 2008–2026 AppstoreSpy bulk catalogue crawler (Level 2: up to 1M+ games).
// Shards across all 17 Google Play + 16 App Store game categories and release_date windows
// (with automatic recursive splitting if any shard hits the 10,000 API page cap).
// Uses limit=1000 (1 credit per 1,000 games), saves checkpoint state after each shard so
// re-running resumes with 0 wasted credits.
import { loadEnv } from './auth.js';
import { db, getSetting, setSetting } from './db.js';
import { loadPlatforms } from './core/registry.js';
import { fetchSpyCredits, hasSpyApiKey, normalizeSpyApp, spyRequest } from './modules/mobile/lib/appstorespy.js';
import { rebuildPairsSignalsWavesAndLinks } from './modules/mobile/sync.js';

loadEnv();
// The platform modules create the tables this script writes (apps…), and the rebuild calls every module's linkMobile.
await loadPlatforms();

const GP_GAME_CATEGORIES = [
  'GAME_ACTION', 'GAME_ADVENTURE', 'GAME_ARCADE', 'GAME_BOARD', 'GAME_CARD', 'GAME_CASINO',
  'GAME_CASUAL', 'GAME_EDUCATIONAL', 'GAME_MUSIC', 'GAME_PUZZLE', 'GAME_RACING',
  'GAME_ROLE_PLAYING', 'GAME_SIMULATION', 'GAME_SPORTS', 'GAME_STRATEGY', 'GAME_TRIVIA', 'GAME_WORD',
];

const IOS_GAME_CATEGORIES = [
  'GAMES_ACTION', 'GAMES_ADVENTURE', 'GAMES_ARCADE', 'GAMES_BOARD', 'GAMES_CARD', 'GAMES_CASINO',
  'GAMES_FAMILY', 'GAMES_MUSIC', 'GAMES_PUZZLE', 'GAMES_RACING', 'GAMES_ROLE_PLAYING',
  'GAMES_SIMULATION', 'GAMES_SPORTS', 'GAMES_STRATEGY', 'GAMES_TRIVIA', 'GAMES_WORD',
];

// Release date windows spanning from the very beginning of mobile stores (<=2014, 12-18+ years old) through 2026
const DATE_WINDOWS = [
  [null, '2014-12-31'],
  ['2015-01-01', '2017-12-31'],
  ['2018-01-01', '2019-12-31'],
  ['2020-01-01', '2021-12-31'],
  ['2022-01-01', '2022-12-31'],
  ['2023-01-01', '2023-12-31'],
  ['2024-01-01', '2024-12-31'],
  ['2025-01-01', '2025-12-31'],
  ['2026-01-01', '2026-12-31'],
];

const PLAY_BULK_FIELDS = [
  'id', 'bundle', 'name', 'developer_name', 'developer_id', 'icon', 'category', 'category_type',
  'release_date', 'update_date', 'version', 'size', 'iap', 'about_country',
  'revenue_month', 'revenue_lifetime', 'downloads_month', 'downloads_lifetime',
  'downloads_daily', 'downloads_exact', 'ipd',
  'rating_avg', 'rating_count', 'review_count', 'ads', 'advertised', 'website', 'url',
];

const IOS_BULK_FIELDS = [
  'id', 'bundle', 'name', 'developer_name', 'developer_id', 'icon', 'category', 'category_type',
  'release_date', 'update_date', 'version', 'size', 'iap',
  'revenue_month', 'revenue_lifetime', 'downloads_month', 'downloads_lifetime',
  'rating_avg', 'rating_count', 'review_count', 'ads', 'advertised', 'website', 'support', 'url',
];

function isCjk(text) {
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(String(text || ''));
}

const bulkUpsertStmt = db.prepare(`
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
    ?, '{}', '[]', ?, ?, ?, ?,
    ?, NULL, ?, ?, ?, ?, NULL, NULL,
    ?, 0, ?, NULL, 0, NULL,
    ?, NULL, ?, ?, ?,
    ?, ?, ?, NULL, NULL, NULL,
    NULL, ?, ?, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL,
    '["us"]', 0, 0, ?, NULL, 0, 0, NULL, ?
  )
  ON CONFLICT(store, id) DO UPDATE SET
    title = COALESCE(NULLIF(excluded.title, ''), apps.title),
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
    reviews = COALESCE(excluded.reviews, apps.reviews),
    offers_iap = excluded.offers_iap,
    installs = COALESCE(excluded.installs, apps.installs),
    downloads_exact = COALESCE(excluded.downloads_exact, apps.downloads_exact),
    downloads_lifetime = COALESCE(excluded.downloads_lifetime, apps.downloads_lifetime),
    downloads_daily = COALESCE(excluded.downloads_daily, apps.downloads_daily),
    downloads_month = CASE WHEN excluded.downloads_month > 0 THEN excluded.downloads_month ELSE apps.downloads_month END,
    revenue_month = CASE WHEN excluded.revenue_month > 0 THEN excluded.revenue_month ELSE apps.revenue_month END,
    revenue_lifetime = CASE WHEN excluded.revenue_lifetime > 0 THEN excluded.revenue_lifetime ELSE apps.revenue_lifetime END,
    spy_json = excluded.spy_json,
    has_this_month = CASE WHEN excluded.has_this_month = 1 THEN 1 ELSE apps.has_this_month END,
    is_local_cjk = excluded.is_local_cjk
`);

function insertBatch(rows) {
  if (!rows.length) return;
  db.exec('BEGIN');
  try {
    for (const a of rows) {
      const hasMonth = (a.revenue_month > 0 || a.downloads_month > 0) ? 1 : 0;
      const localCjk = isCjk(a.title) || ['cn', 'tw', 'jp', 'kr'].includes((a.publisher_country || '').toLowerCase()) ? 1 : 0;
      bulkUpsertStmt.run(
        a.store, a.id, a.kind || 'game', a.title || a.id, a.developer || '', a.developer_id || null,
        a.publisher_country || null, a.genre || 'Casual',
        JSON.stringify(a.categories ?? []),
        a.icon || '', a.url || '', a.bundle_id || a.id, a.country || 'us',
        a.released || null, a.updated || null, a.version || null,
        a.score ?? null, a.ratings ?? null,
        a.reviews ?? null, a.offers_iap ? 1 : 0,
        a.installs ?? null, a.downloads_exact ?? null, a.downloads_lifetime ?? null, a.downloads_daily ?? null,
        a.downloads_month ?? 0, a.revenue_month ?? 0, a.revenue_lifetime ?? 0,
        JSON.stringify({ websiteUrl: a.website_url || null }),
        JSON.stringify(a.spy),
        hasMonth, localCjk
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

function splitDateRange(fromStr, toStr) {
  const startMs = Date.parse(`${fromStr || '2008-01-01'}T00:00:00Z`);
  const endMs = Date.parse(`${toStr}T00:00:00Z`);
  const spanDays = Math.round((endMs - startMs) / 86_400_000);
  if (spanDays < 45) return null;
  const midMs = Math.floor((startMs + endMs) / 2);
  const midStr = new Date(midMs).toISOString().slice(0, 10);
  const nextStr = new Date(midMs + 86_400_000).toISOString().slice(0, 10);
  return [
    [fromStr, midStr],
    [nextStr, toStr],
  ];
}

function shardKey(s) {
  return `${s.store}|${s.category}|${s.from ?? 'start'}|${s.to ?? 'end'}`;
}

export async function runFullBulkCrawl({
  stores = ['gp', 'ios'],
  maxCredits = 2000,
  minReserve = 500,
  concurrency = 2,
  reset = false,
} = {}) {
  if (!hasSpyApiKey()) throw new Error('Chưa cấu hình APPSTORESPY_API_KEY trong .env');

  const startTime = Date.now();
  const startedAt = new Date().toISOString();
  const creditsBefore = (await fetchSpyCredits({ fresh: true })).remaining;

  const saved = reset ? { done: [] } : getSetting('bulk_crawl_state', { done: [] });
  const doneSet = new Set(Array.isArray(saved?.done) ? saved.done : []);

  const queue = [];
  for (const store of stores) {
    const cats = store === 'gp' ? GP_GAME_CATEGORIES : IOS_GAME_CATEGORIES;
    for (const category of cats) {
      for (const [from, to] of DATE_WINDOWS) {
        const shard = { store, category, from, to };
        if (!doneSet.has(shardKey(shard))) queue.push(shard);
      }
    }
  }

  let creditsUsed = 0;
  let lastRemaining = creditsBefore;
  let totalRowsFetched = 0;
  let shardsCompleted = 0;
  let stoppedReason = null;
  let lastRebuildAt = 0;

  console.log(`[BulkCrawl] Starting: ${queue.length} pending shards (${doneSet.size} already done) | creditsBefore=${creditsBefore} | cap=${maxCredits} | reserve=${minReserve}`);

  async function processShard(shard) {
    const endpoint = shard.store === 'gp' ? '/play/apps/query' : '/ios/apps/query';
    const fields = shard.store === 'gp' ? PLAY_BULK_FIELDS : IOS_BULK_FIELDS;
    const releaseFilter = {};
    if (shard.from) releaseFilter.gte = shard.from;
    if (shard.to) releaseFilter.lte = shard.to;

    const filter = {
      published: true,
      category_type: 'GAME',
      category: shard.category,
      release_date: releaseFilter,
    };

    let shardRows = 0;
    let hitCap = false;

    for (let page = 1; page <= 10; page++) {
      if (stoppedReason) return;
      if (creditsUsed >= maxCredits) {
        stoppedReason = `Reached maxCredits cap (${maxCredits})`;
        return;
      }
      if (lastRemaining != null && lastRemaining <= minReserve) {
        stoppedReason = `Reached minimum credit reserve (${minReserve})`;
        return;
      }

      try {
        const res = await spyRequest(endpoint, {
          method: 'POST',
          body: {
            limit: 1000,
            page,
            country: 'US',
            sort: '-downloads_month',
            fields,
            filter,
          },
          source: 'sync:catalogue',
          subject: `${shard.category} ${shard.from ?? '2008'}..${shard.to} p${page}`,
          store: shard.store,
          timeoutMs: 30_000,
          retries: 5,
        });

        creditsUsed += res.cost ?? 1;
        if (res.remaining != null) lastRemaining = res.remaining;

        const rawList = Array.isArray(res.data?.data) ? res.data.data : [];
        if (rawList.length) {
          const normalized = [];
          for (const raw of rawList) {
            const n = normalizeSpyApp(shard.store, raw);
            if (n) normalized.push(n);
          }
          insertBatch(normalized);
          shardRows += normalized.length;
          totalRowsFetched += normalized.length;
        }

        if (rawList.length < 1000) break;
        if (page === 10 && rawList.length === 1000) hitCap = true;
      } catch (err) {
        if (err.status === 402 || err.status === 403) {
          stoppedReason = err.message;
          return;
        }
        // Transient network error on one page: stop this shard without marking done so resume retries it
        console.error(`[BulkCrawl] Error on ${shardKey(shard)} p${page}: ${err.message}`);
        return;
      }
    }

    // If this date window hit the 10,000 API cap, split it in half to capture the overflow!
    if (hitCap && !stoppedReason) {
      const halves = splitDateRange(shard.from, shard.to);
      if (halves) {
        for (const [hFrom, hTo] of halves) {
          const sub = { store: shard.store, category: shard.category, from: hFrom, to: hTo };
          if (!doneSet.has(shardKey(sub))) queue.push(sub);
        }
      }
    }

    doneSet.add(shardKey(shard));
    shardsCompleted++;
    setSetting('bulk_crawl_state', { done: [...doneSet], updatedAt: new Date().toISOString() });

    if (shardsCompleted % 15 === 0 || shardRows >= 3000) {
      const elapsedSec = Math.round((Date.now() - startTime) / 1000);
      const dbTotal = db.prepare("SELECT COUNT(*) AS n FROM apps WHERE kind = 'game'").get().n;
      console.log(`[BulkCrawl] ${elapsedSec}s | shards=${shardsCompleted} (q=${queue.length}) | fetched=${totalRowsFetched.toLocaleString()} | dbGames=${dbTotal.toLocaleString()} | creditsUsed=${creditsUsed} | remaining=${lastRemaining}`);
    }

    // Periodically refresh signals/pairs every 150k rows so live web UI stays fresh during long crawl
    if (totalRowsFetched - lastRebuildAt >= 150_000) {
      lastRebuildAt = totalRowsFetched;
      try { rebuildPairsSignalsWavesAndLinks(); } catch { /* ignore */ }
    }
  }

  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length > 0 && !stoppedReason) {
      const shard = queue.shift();
      if (!shard || doneSet.has(shardKey(shard))) continue;
      await processShard(shard);
    }
  });
  await Promise.all(workers);

  console.log('[BulkCrawl] Rebuilding pairs, signals, and waves...');
  rebuildPairsSignalsWavesAndLinks();

  const creditsAfter = (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: lastRemaining }))).remaining;
  const counts = db.prepare('SELECT store, kind, COUNT(*) AS n FROM apps GROUP BY store, kind').all();
  const gpN = counts.filter(r => r.store === 'gp' && r.kind === 'game').reduce((s, r) => s + r.n, 0);
  const iosN = counts.filter(r => r.store === 'ios' && r.kind === 'game').reduce((s, r) => s + r.n, 0);

  db.prepare('INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error) VALUES (?, ?, ?, ?, 0, ?)').run(
    startedAt, new Date().toISOString(),
    JSON.stringify({ source: 'spy', kinds: ['game'], stores, countries: ['us'], bulk: true }),
    JSON.stringify({
      charts: [],
      details: [],
      spy: [
        { store: 'gp', task: 'catalogue', apps: gpN, asked: gpN },
        { store: 'ios', task: 'catalogue', apps: iosN, asked: iosN },
      ],
      credits: creditsBefore != null && creditsAfter != null ? { before: creditsBefore, after: creditsAfter } : undefined,
    }),
    stoppedReason
  );

  const summary = {
    elapsedSec: Math.round((Date.now() - startTime) / 1000),
    shardsCompleted,
    pendingShards: queue.length,
    totalRowsFetched,
    counts,
    credits: { before: creditsBefore, after: creditsAfter, used: creditsUsed },
    stoppedReason,
  };
  console.log('[BulkCrawl] DONE:', JSON.stringify(summary, null, 2));
  return summary;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('bulk-crawl.js')) {
  const reset = process.argv.includes('--reset');
  const maxArg = process.argv.find(a => a.startsWith('--max-credits='));
  const maxCredits = maxArg ? Number(maxArg.split('=')[1]) : 2000;
  await runFullBulkCrawl({ maxCredits, reset });
}
