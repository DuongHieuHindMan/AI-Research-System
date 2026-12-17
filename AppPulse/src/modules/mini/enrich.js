// Cross-store enrichment of mini-game chart rows (moved verbatim from src/sources/minigames.js enrichMinigames and helpers):
// App Store CN/US + Google Play matching, Sensor Tower estimates, TapTap/Yingyongbao APK links, English names.
import { UA, TAPTAP_XUA } from './util.js';
// The full Google Play page parser: matched apps need its install count (Tổng lượt tải, Lượt tải ngày) as well.
import { fetchGooglePlayDetail } from '../mobile/lib/googleplay.js';

// Sensor Tower public overview batch API (copy of fetchSensorTowerBatch; only the fields enrichment reads are kept).
async function fetchSensorTowerBatch(store, ids) {
  const os = store === 'gp' ? 'android' : 'ios';
  const unique = [...new Set(ids.map(String).filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < unique.length; i += 25) {
    const chunk = unique.slice(i, i + 25);
    const url = `https://app.sensortower.com/api/${os}/apps?app_ids=${encodeURIComponent(chunk.join(','))}`;
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const json = await res.json();
      for (const a of json?.apps ?? []) {
        const dl = a.humanized_worldwide_last_month_downloads?.downloads ?? null;
        const rev = a.humanized_worldwide_last_month_revenue?.revenue ?? null;
        out.set(String(a.app_id), {
          unified_app_id: a.unified_app_id || null,
          name: a.name || a.humanized_name || null,
          publisher_name: a.publisher_name || null,
          revenue: typeof rev === 'number' ? rev : null,
          downloads: typeof dl === 'number' ? dl : null,
          icon_url: a.icon_url || null,
          release_date: a.release_date ? a.release_date.slice(0, 10) : null,
        });
      }
    } catch {
      // keep partial results
    }
  }
  return out;
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const results = new Array(items.length);
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------- Title normalization & matching helpers ----------

const CN_SUFFIX_RE = /(?:官方正版|官方游戏|官方版|正版手游|正版|手游|小游戏|微信版|互通版|极速版|怀旧版|经典版|测试版|体验服)$/g;

export function cleanTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[\s:：\-–—·•|()（）【】《》!！?？,，.。~～'"“”‘’+]+/g, '')
    .replace(CN_SUFFIX_RE, '')
    .trim();
}

function baseTitle(s) {
  const raw = String(s || '').replace(/[®™©]/g, '').trim();
  const split = raw.split(/[:：\-–—|·•(（【]/)[0];
  return cleanTitle(split || raw);
}

function extractEnglishPart(s) {
  const m = String(s || '').replace(/[®™©]/g, '').match(/[A-Za-z][A-Za-z0-9 '&:!-]{2,}/g);
  if (!m) return null;
  const best = m.map(x => x.trim()).filter(x => x.length >= 4).sort((a, b) => b.length - a.length)[0];
  return best || null;
}

function shortEnglishName(title) {
  const clean = String(title || '').replace(/[®™©]/g, '').trim();
  if (!clean || /[\u4e00-\u9fff]/.test(clean)) return null;
  const parts = clean.split(/\s*[:\-–—|]\s*/);
  if (parts[0] && parts[0].length >= 4 && clean.length > 26) return parts[0].trim();
  return clean;
}

function scoreCnTitleMatch(miniName, candidateName, miniPub = '', candPub = '') {
  const mFull = cleanTitle(miniName);
  const mBase = baseTitle(miniName);
  const cFull = cleanTitle(candidateName);
  const cBase = baseTitle(candidateName);
  if (!mFull || !cFull) return 0;

  let score = 0;
  if (cFull === mFull) score = 100;
  else if (cBase === mFull && mFull.length >= 2) score = 96;
  else if (cFull === mBase && mBase.length >= 3) score = 92;
  else if (cBase === mBase && mBase.length >= 3 && mBase.length >= mFull.length * 0.55) score = 88;
  else if (mFull.length >= 3 && cFull.startsWith(mFull)) score = 86;
  else if (cFull.length >= 3 && mFull.startsWith(cFull) && cFull.length >= mFull.length * 0.6) score = 82;
  else if (cBase.length >= 4 && mFull.endsWith(cBase)) {
    // e.g. 腾讯欢乐斗地主 -> 欢乐斗地主
    score = 81;
  }

  if (score === 0) return 0;

  // Publisher overlap bonus
  const mp = cleanTitle(miniPub);
  const cp = cleanTitle(candPub);
  if (mp && cp && (mp.includes(cp.slice(0, 4)) || cp.includes(mp.slice(0, 4)))) {
    score += 6;
  }
  return score;
}
// ---------- 2. English Name Translation (Batch) ----------

async function batchTranslateToEnglish(names) {
  const out = new Map();
  const unique = [...new Set(names.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 25) {
    const chunk = unique.slice(i, i + 25);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=${encodeURIComponent(chunk.join('\n'))}`;
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) continue;
      const json = await res.json();
      const translated = (json?.[0] ?? []).map(seg => seg?.[0] || '').join('');
      const lines = translated.split(/\r?\n/);
      if (lines.length === chunk.length) {
        chunk.forEach((cn, idx) => {
          const en = lines[idx]?.trim();
          if (en) out.set(cn, en);
        });
      }
    } catch {
      // optional
    }
  }
  return out;
}

// ---------- 3. APK Cross-Check (TapTap CN + Yingyongbao 应用宝) ----------

async function searchTapTapApk(name) {
  try {
    const url = `https://www.taptap.cn/webapiv2/search/v2/app?kw=${encodeURIComponent(name)}&from=0&limit=5&X-UA=${TAPTAP_XUA}`;
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const json = await res.json();
    let best = null;
    let bestScore = 0;
    for (const entry of json?.data?.list ?? []) {
      const app = entry?.app;
      if (!app?.id || !app?.title) continue;
      const sc = scoreCnTitleMatch(name, app.title);
      if (sc > bestScore) {
        bestScore = sc;
        best = {
          source: 'taptap',
          url: `https://www.taptap.cn/app/${app.id}`,
          pkg: app.identifier || `taptap:${app.id}`,
        };
      }
    }
    return bestScore >= 85 ? best : null;
  } catch {
    return null;
  }
}

async function searchYybApk(name) {
  try {
    const url = `https://sj.qq.com/search?q=${encodeURIComponent(name)}`;
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const html = await res.text();
    const nd = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!nd) return null;
    const str = nd[1];
    let best = null;
    let bestScore = 0;
    for (const m of str.matchAll(/"pkg_name":"([^"]+)"[^}]{0,260}"name":"([^"]+)"/g)) {
      const pkg = m[1];
      const title = m[2];
      if (!pkg.includes('.') || pkg.startsWith('wx')) continue;
      const sc = scoreCnTitleMatch(name, title);
      if (sc > bestScore) {
        bestScore = sc;
        best = {
          source: 'yyb',
          url: `https://sj.qq.com/appdetail/${encodeURIComponent(pkg)}`,
          pkg,
        };
      }
    }
    return bestScore >= 85 ? best : null;
  } catch {
    return null;
  }
}

// ---------- 4. App Store (CN + Global) & Google Play Cross-Matching ----------

// Apple's search & lookup API takes about 20 calls a minute from one IP; past that it answers 403 for a while.
// Every call waits for its slot; a 403 waits out the block once, then gives up (null = unknown, not "no match").
const ITUNES_GAP_MS = 3200;
const ITUNES_BLOCK_WAIT_MS = 65_000;
let itunesNextSlot = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function itunesSlot() {
  const now = Date.now();
  const at = Math.max(now, itunesNextSlot);
  itunesNextSlot = at + ITUNES_GAP_MS;
  if (at > now) await sleep(at - now);
}

const isGameItem = r => r.trackId && (r.primaryGenreId === 6014 || (r.genres ?? []).includes('Games'));

async function itunesGet(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await itunesSlot();
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (res.status === 403 || res.status === 429) {
        itunesNextSlot = Math.max(itunesNextSlot, Date.now() + ITUNES_BLOCK_WAIT_MS);
        continue;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }
  return null;
}

async function searchItunesRaw(term, country = 'cn', limit = 8) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${encodeURIComponent(country)}&entity=software&limit=${limit}`;
  const json = await itunesGet(url);
  return json ? (json.results ?? []).filter(isGameItem) : null;
}

// Known App Store ids, 150 to a call. Same fields as a search result.
async function lookupItunesRaw(ids, country = 'cn') {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const json = await itunesGet(`https://itunes.apple.com/lookup?id=${chunk.join(',')}&country=${encodeURIComponent(country)}`);
    for (const r of json?.results ?? []) if (isGameItem(r)) out.set(String(r.trackId), r);
  }
  return out;
}

async function searchGooglePlayPkgs(term, country = 'tw', lang = 'zh-TW', limit = 4) {
  try {
    const url = `https://play.google.com/store/search?q=${encodeURIComponent(term)}&c=apps&hl=${encodeURIComponent(lang)}&gl=${encodeURIComponent(country)}`;
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const html = await res.text();
    const pkgs = [];
    const seen = new Set();
    for (const m of html.matchAll(/\/store\/apps\/details\?id=([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/g)) {
      const pkg = m[1];
      if (seen.has(pkg)) continue;
      seen.add(pkg);
      pkgs.push(pkg);
      if (pkgs.length >= limit) break;
    }
    return pkgs;
  } catch {
    return [];
  }
}

function buildListingFromTracked(app) {
  return {
    store: app.store,
    id: String(app.id),
    title: app.title,
    developer: app.developer || '',
    icon: app.icon || '',
    url: app.url || (app.store === 'gp'
      ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(app.id)}`
      : `https://apps.apple.com/app/id${app.id}`),
    released: app.released || null,
    revenue_month: app.revenue_month || 0,
    downloads_month: app.downloads_month || 0,
    tracked: true,
    byIcon: false,
  };
}

function buildIosListing(item, st, trackedMap) {
  const id = String(item.trackId);
  const tracked = trackedMap.get(`ios:${id}`);
  if (tracked) {
    return {
      ...buildListingFromTracked(tracked),
      revenue_month: Math.max(tracked.revenue_month || 0, st?.revenue || 0),
      downloads_month: Math.max(tracked.downloads_month || 0, st?.downloads || 0),
      released: tracked.released || (item.releaseDate || '').slice(0, 10) || st?.release_date || null,
    };
  }
  return {
    store: 'ios',
    id,
    title: item.trackName || st?.name || id,
    developer: item.artistName || st?.publisher_name || '',
    icon: item.artworkUrl512 || item.artworkUrl100 || st?.icon_url || '',
    url: item.trackViewUrl || st?.url || `https://apps.apple.com/cn/app/id${id}`,
    released: (item.releaseDate || '').slice(0, 10) || st?.release_date || null,
    revenue_month: st?.revenue || 0,
    downloads_month: st?.downloads || 0,
    tracked: false,
    byIcon: false,
  };
}

function buildGpListing(pkg, st, trackedMap, detail = null) {
  const tracked = trackedMap.get(`gp:${pkg}`);
  if (tracked) {
    return {
      ...buildListingFromTracked(tracked),
      revenue_month: Math.max(tracked.revenue_month || 0, st?.revenue || 0),
      downloads_month: Math.max(tracked.downloads_month || 0, st?.downloads || 0),
      released: tracked.released || detail?.released || st?.release_date || null,
    };
  }
  return {
    store: 'gp',
    id: pkg,
    title: detail?.title || st?.name || pkg,
    developer: detail?.developer || st?.publisher_name || '',
    icon: detail?.icon || st?.icon_url || '',
    url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}`,
    released: detail?.released || st?.release_date || null,
    revenue_month: st?.revenue || 0,
    downloads_month: st?.downloads || 0,
    // Google Play's own install count, and the daily average since release it gives (the store tabs' Tổng lượt tải
    // and Lượt tải ngày); a tracked app's come from its row when the table is read (withAppFigures in db.js).
    installs_total: detail?.downloads_exact ?? detail?.installs ?? null,
    installs_text: detail?.installs_text ?? null,
    downloads_daily: detail?.downloads_daily ?? null,
    daily_method: detail?.downloads_daily != null ? 'lifetime' : null,
    tracked: false,
    byIcon: false,
  };
}

function buildIosDetail(item, tracked) {
  if (!item) return null;
  const screenshots = [...(item.screenshotUrls ?? []), ...(item.ipadScreenshotUrls ?? [])].slice(0, 10);
  return {
    id: String(item.trackId),
    title: item.trackName || '',
    developer: item.artistName || '',
    url: item.trackViewUrl || `https://apps.apple.com/cn/app/id${item.trackId}`,
    icon: item.artworkUrl512 || item.artworkUrl100 || '',
    description: item.description || '',
    screenshots,
    tracked: Boolean(tracked),
  };
}

/**
 * Enriches normalized mini-game records with:
 * - App Store CN match (by Chinese title)
 * - Sensor Tower revenue, downloads, and unified_app_id
 * - Google Play & Global App Store counterparts verified by Sensor Tower unified_app_id (or exact title)
 * - APK links (TapTap / Yingyongbao)
 * - English names (official global title or batch translation)
 *
 * @param {object[]} games
 * @param {{ trackedApps?: object[], existingByKey?: Map<string, object>, unmatchedSet?: Set<string>, itunesSearchBudget?: number }} opts
 *   itunesSearchBudget: App Store searches per run (Apple allows ~20 a minute); .env MINIGAME_ITUNES_SEARCHES, default 60.
 */
export async function enrichMinigames(games, { trackedApps = [], pairedIosByGp = new Map(), existingByKey = new Map(), unmatchedSet = new Set(), itunesSearchBudget = Number(process.env.MINIGAME_ITUNES_SEARCHES) || 60 } = {}) {
  if (!games.length) return games;

  // Fill missing genre from same-named game on the sibling platform (e.g. Douyin numeric genre -> WeChat genre)
  const genreByName = new Map();
  for (const g of games) {
    if (g.genre && !genreByName.has(cleanTitle(g.name))) genreByName.set(cleanTitle(g.name), g.genre);
  }
  for (const g of games) {
    if (!g.genre) g.genre = genreByName.get(cleanTitle(g.name)) || null;
  }

  // Build tracked app indexes (by store:id and by Sensor Tower unified_app_id)
  const trackedByKey = new Map();
  const trackedByUnified = new Map();
  for (const a of trackedApps) {
    trackedByKey.set(`${a.store}:${a.id}`, a);
    const uid = a.sensortower?.unified_app_id;
    if (uid) {
      if (!trackedByUnified.has(uid)) trackedByUnified.set(uid, []);
      trackedByUnified.get(uid).push(a);
    }
  }

  // 1. Batch translate names that don't yet have an English name cached
  const namesToTranslate = games
    .filter(g => !existingByKey.get(`${g.platform}:${g.id}`)?.name_en)
    .map(g => g.name);
  const translatedPromise = namesToTranslate.length ? batchTranslateToEnglish(namesToTranslate) : Promise.resolve(new Map());

  // 2. Match each mini-game to App Store China
  const cnMatchByKey = new Map(); // gameKey -> raw iTunes CN item
  const pickCnMatch = (g, results) => {
    let best = null;
    let bestScore = 0;
    for (const r of results) {
      let sc = scoreCnTitleMatch(g.name, r.trackName, g.publisher, r.artistName);
      if (sc >= 80 && (r.userRatingCount ?? 0) >= 100) sc += 3;
      if (sc > bestScore) {
        bestScore = sc;
        best = r;
      }
    }
    if (best && bestScore >= 80) cnMatchByKey.set(`${g.platform}:${g.id}`, best);
  };

  // 2a. Games matched on an earlier run: their App Store ids again, in one lookup call, instead of a search each.
  const knownIosIds = new Map(); // gameKey -> [ids]
  for (const g of games) {
    const prev = existingByKey.get(`${g.platform}:${g.id}`);
    const ids = new Set([
      ...(prev?.listings ?? []).filter(l => l.store === 'ios').map(l => String(l.id)),
      prev?.ios_detail?.id ? String(prev.ios_detail.id) : null,
    ].filter(Boolean));
    if (ids.size) knownIosIds.set(`${g.platform}:${g.id}`, [...ids]);
  }
  const knownItems = await lookupItunesRaw([...new Set([...knownIosIds.values()].flat())], 'cn');
  for (const g of games) {
    const items = (knownIosIds.get(`${g.platform}:${g.id}`) ?? []).map(id => knownItems.get(id)).filter(Boolean);
    if (items.length) pickCnMatch(g, items);
  }

  // 2b. Search the rest, within the per-run budget: games new to the charts first, then by their best rank.
  //     What is left over is searched on the following runs.
  const bestRank = g => Math.min(...g.ranks.map(r => r.rank), 9999);
  const toSearch = games
    .filter(g => !cnMatchByKey.has(`${g.platform}:${g.id}`))
    .sort((a, b) => Number(existingByKey.has(`${a.platform}:${a.id}`)) - Number(existingByKey.has(`${b.platform}:${b.id}`)) || bestRank(a) - bestRank(b))
    .slice(0, itunesSearchBudget);
  await runPool(toSearch, 3, async g => {
    const results = await searchItunesRaw(g.name, 'cn', 8);
    if (results) pickCnMatch(g, results);
  });

  // 3. Batch Sensor Tower iOS lookup for all matched CN iOS apps
  const cnIosIds = [...new Set([...cnMatchByKey.values()].map(x => String(x.trackId)))];
  const stCnIosMap = cnIosIds.length ? await fetchSensorTowerBatch('ios', cnIosIds) : new Map();

  // 4. Search Google Play (TW/zh-TW) for candidate packages per mini-game (concurrency 6)
  //    Also pull any English subtitle found in CN iOS title (e.g. "浪漫餐厅™-Gossip Harbor" -> "Gossip Harbor")
  const gpCandidatesByKey = new Map();
  await runPool(games, 6, async g => {
    const key = `${g.platform}:${g.id}`;
    const cnItem = cnMatchByKey.get(key);
    const cnSt = cnItem ? stCnIosMap.get(String(cnItem.trackId)) : null;
    const uid = cnSt?.unified_app_id;

    // If our tracked DB already has a GP app with this exact unified_app_id, no need to scrape GP search!
    const trackedUnifiedGp = uid ? (trackedByUnified.get(uid) ?? []).find(a => a.store === 'gp') : null;
    if (trackedUnifiedGp) {
      gpCandidatesByKey.set(key, [trackedUnifiedGp.id]);
      return;
    }

    const pkgs = await searchGooglePlayPkgs(g.name, 'tw', 'zh-TW', 4);
    const enHint = cnItem ? extractEnglishPart(cnItem.trackName) : null;
    if (enHint && enHint.length >= 5) {
      const enPkgs = await searchGooglePlayPkgs(enHint, 'us', 'en', 2);
      for (const p of enPkgs) {
        if (!pkgs.includes(p)) pkgs.push(p);
      }
    }
    gpCandidatesByKey.set(key, pkgs.slice(0, 5));
  });

  // 5. Batch Sensor Tower Android lookup for ALL candidate GP packages
  const allGpPkgs = [...new Set([...gpCandidatesByKey.values()].flat())];
  const stGpMap = allGpPkgs.length ? await fetchSensorTowerBatch('gp', allGpPkgs) : new Map();

  // 6. Verify GP matches (Tier 1: exact unified_app_id match; Tier 2: direct CN title match when no CN iOS exists)
  const gpMatchByKey = new Map(); // gameKey -> { pkg, st, unifiedMatch }
  for (const g of games) {
    const key = `${g.platform}:${g.id}`;
    const cnItem = cnMatchByKey.get(key);
    const cnSt = cnItem ? stCnIosMap.get(String(cnItem.trackId)) : null;
    const cnUid = cnSt?.unified_app_id || null;
    const pkgs = gpCandidatesByKey.get(key) ?? [];

    let chosen = null;
    if (cnUid) {
      // Prefer exact Sensor Tower unified_app_id match (highest revenue wins if multiple regional SKUs)
      const unifiedHits = pkgs
        .map(pkg => ({ pkg, st: stGpMap.get(pkg) }))
        .filter(x => x.st && x.st.unified_app_id === cnUid)
        .sort((a, b) => (b.st.revenue ?? 0) - (a.st.revenue ?? 0) || (b.st.downloads ?? 0) - (a.st.downloads ?? 0));
      if (unifiedHits.length) {
        chosen = { ...unifiedHits[0], unifiedMatch: true };
      }
    }

    if (!chosen) {
      // Fallback: direct title match on GP (e.g. game exists on GP TW/Global with exact CN title)
      let best = null;
      let bestScore = 0;
      for (const pkg of pkgs) {
        const st = stGpMap.get(pkg);
        if (!st?.name) continue;
        const sc = scoreCnTitleMatch(g.name, st.name, g.publisher, st.publisher_name);
        if (sc > bestScore) {
          bestScore = sc;
          best = { pkg, st, unifiedMatch: false };
        }
      }
      if (best && bestScore >= 88) chosen = best;
    }

    if (chosen) gpMatchByKey.set(key, chosen);
  }

  // 7. For matched international GP games, find Global App Store (US) counterpart & verify via unified_app_id
  const globalIosCandidatesByKey = new Map();
  const globalLookupTargets = games.filter(g => {
    const key = `${g.platform}:${g.id}`;
    const gpHit = gpMatchByKey.get(key);
    if (!gpHit?.st?.name || !gpHit.st.unified_app_id) return false;
    // Skip if already in trackedByUnified as global iOS
    const trackedIos = (trackedByUnified.get(gpHit.st.unified_app_id) ?? []).find(a => a.store === 'ios');
    if (trackedIos) return false;
    // Search US App Store when GP title is English or differs from CN iOS title
    const cnItem = cnMatchByKey.get(key);
    return !cnItem || cleanTitle(gpHit.st.name) !== cleanTitle(cnItem.trackName);
  });

  await runPool(globalLookupTargets, 6, async g => {
    const key = `${g.platform}:${g.id}`;
    const gpHit = gpMatchByKey.get(key);
    const items = await searchItunesRaw(gpHit.st.name, 'us', 5);
    if (items?.length) globalIosCandidatesByKey.set(key, items);
  });

  const globalIosIds = [...new Set([...globalIosCandidatesByKey.values()].flat().map(x => String(x.trackId)))];
  const stGlobalIosMap = globalIosIds.length ? await fetchSensorTowerBatch('ios', globalIosIds) : new Map();

  // 8. Google Play's page for every matched GP app not tracked: its install count (Tổng lượt tải, Lượt tải ngày), and
  // the release date or icon Sensor Tower left out
  const gpDetailsByPkg = new Map();
  const gpNeedDetail = [...new Set(
    [...gpMatchByKey.values()]
      .filter(h => !trackedByKey.has(`gp:${h.pkg}`))
      .map(h => h.pkg)
  )];
  await runPool(gpNeedDetail, 5, async pkg => {
    try {
      const d = await fetchGooglePlayDetail(pkg, 'tw');
      gpDetailsByPkg.set(pkg, d);
    } catch {
      try {
        const d = await fetchGooglePlayDetail(pkg, 'us');
        gpDetailsByPkg.set(pkg, d);
      } catch {
        // optional
      }
    }
  });

  // 9. Fetch TapTap / Yingyongbao APK links for games without cached APK (concurrency 6)
  const apkByKey = new Map();
  const gamesNeedApk = games.filter(g => !existingByKey.get(`${g.platform}:${g.id}`)?.apk);
  await runPool(gamesNeedApk, 6, async g => {
    const key = `${g.platform}:${g.id}`;
    const tap = await searchTapTapApk(g.name);
    if (tap) {
      apkByKey.set(key, tap);
      return;
    }
    const yyb = await searchYybApk(g.name);
    if (yyb) apkByKey.set(key, yyb);
  });

  const translatedMap = await translatedPromise;

  // 10. Assemble final listings, ios_detail, apk, and name_en per mini-game
  for (const g of games) {
    const key = `${g.platform}:${g.id}`;
    const prev = existingByKey.get(key);

    // APK
    g.apk = prev?.apk || apkByKey.get(key) || g.apk || null;

    // CN iOS listing
    const cnItem = cnMatchByKey.get(key) || null;
    const cnSt = cnItem ? stCnIosMap.get(String(cnItem.trackId)) : null;
    const cnIosListing = cnItem ? buildIosListing(cnItem, cnSt, trackedByKey) : null;

    // GP listing
    const gpHit = gpMatchByKey.get(key) || null;
    const gpListing = gpHit ? buildGpListing(gpHit.pkg, gpHit.st, trackedByKey, gpDetailsByPkg.get(gpHit.pkg)) : null;

    // Global iOS listing (paired in DB, or tracked DB by unified_app_id, or iTunes US search verified by unified_app_id)
    const uid = gpHit?.st?.unified_app_id || cnSt?.unified_app_id || null;
    let globalIosListing = null;
    let globalIosItem = null;
    const pairedIosId = gpHit ? pairedIosByGp.get(gpHit.pkg) : null;
    const pairedIosApp = pairedIosId ? trackedByKey.get(`ios:${pairedIosId}`) : null;
    if (pairedIosApp && (!cnItem || String(pairedIosApp.id) !== String(cnItem.trackId))) {
      globalIosListing = buildListingFromTracked(pairedIosApp);
    } else if (uid) {
      const trackedIos = (trackedByUnified.get(uid) ?? [])
        .filter(a => a.store === 'ios' && (!cnItem || String(a.id) !== String(cnItem.trackId)))
        .sort((a, b) => (b.revenue_month ?? 0) - (a.revenue_month ?? 0))[0];
      if (trackedIos) {
        globalIosListing = buildListingFromTracked(trackedIos);
      } else {
        const usItems = globalIosCandidatesByKey.get(key) ?? [];
        const matchedUs = usItems
          .map(item => ({ item, st: stGlobalIosMap.get(String(item.trackId)) }))
          .filter(x => x.st && x.st.unified_app_id === uid && (!cnItem || String(x.item.trackId) !== String(cnItem.trackId)))
          .sort((a, b) => (b.st.revenue ?? 0) - (a.st.revenue ?? 0) || (b.st.downloads ?? 0) - (a.st.downloads ?? 0))[0];
        if (matchedUs) {
          globalIosItem = matchedUs.item;
          globalIosListing = buildIosListing(matchedUs.item, matchedUs.st, trackedByKey);
        }
      }
    }

    // Choose best iOS version: prefer Global iOS when its revenue/downloads meet or beat CN iOS
    let chosenIos = cnIosListing;
    let chosenIosItem = cnItem;
    let usedGlobalIos = false;
    if (globalIosListing) {
      const cnRev = cnIosListing?.revenue_month ?? 0;
      const cnDl = cnIosListing?.downloads_month ?? 0;
      const glRev = globalIosListing.revenue_month ?? 0;
      const glDl = globalIosListing.downloads_month ?? 0;
      if (!cnIosListing || glRev > cnRev || (glRev === cnRev && glDl >= cnDl)) {
        chosenIos = globalIosListing;
        chosenIosItem = globalIosItem || cnItem;
        usedGlobalIos = true;
      }
    }

    // Decide final [gp, ios] listings:
    // - International dual-store games (e.g. Whiteout Survival, Gossip Harbor, Wild Water World, 肥鹅美食街) -> [gp, ios]
    // - If CN iOS dominates (>20x GP revenue) and GP is a tiny foreign port (<$20K rev & different name, e.g. BangBang Survivor $5K vs 向僵尸开炮 $1M),
    //   keep only CN iOS so the row stays focused on the main app (matching the original app behavior).
    const listings = [];
    if (gpListing && chosenIos) {
      const gpRev = gpListing.revenue_month ?? 0;
      const gpDl = gpListing.downloads_month ?? 0;
      const iosRev = chosenIos.revenue_month ?? 0;
      const sameTitle = cleanTitle(gpListing.title) === cleanTitle(chosenIos.title);
      const gpIsSubstantial = usedGlobalIos || sameTitle || gpRev >= 20_000 || gpDl >= 20_000 || (iosRev > 0 && gpRev >= iosRev * 0.05);
      if (gpIsSubstantial) {
        listings.push(gpListing, chosenIos);
      } else {
        listings.push(chosenIos);
      }
    } else if (gpListing) {
      listings.push(gpListing);
    } else if (chosenIos) {
      listings.push(chosenIos);
    }

    // Respect Owner's manual unmatches
    g.listings = listings.filter(l => !unmatchedSet.has(`${g.platform}:${g.id}:${l.store}:${l.id}`));

    // Detail drawer iOS screenshots & description
    const iosListing = g.listings.find(l => l.store === 'ios');
    if (chosenIosItem && iosListing) {
      g.ios_detail = buildIosDetail(chosenIosItem, iosListing.tracked);
    } else if (prev?.ios_detail) {
      g.ios_detail = prev.ios_detail;
    }

    // English name: prefer official English name from matched global app, else batch translation
    const officialEn = g.listings.map(l => shortEnglishName(l.title)).find(Boolean);
    g.name_en = officialEn || prev?.name_en || translatedMap.get(g.name) || null;
  }

  return games;
}

