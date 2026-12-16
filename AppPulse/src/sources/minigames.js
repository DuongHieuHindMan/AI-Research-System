// Free public WeChat & Douyin Mini-Game rankings (Gravity Engine + MomoRank)
// with cross-platform App Store (CN + Global) & Google Play matching,
// Sensor Tower revenue/download estimates, TapTap/Yingyongbao APK links,
// and English name translation. Free; with a Gravity account in .env the charts go to top 100.

import crypto from 'node:crypto';
import { fetchSensorTowerBatch } from './estimates.js';
import { fetchGooglePlayDetail } from './googleplay.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TAPTAP_XUA = 'V%3D1%26PN%3DTapTap%26VN_CODE%3D20601%26LOC%3DCN%26LANG%3Dzh_CN%26CH%3Ddefault%26UID%3D0%26NT%3D1%26SR%3D1920x1080%26DEB%3DChrome%26DEM%3DWindows%26OSV%3D10%26PLT%3DPC';

const GRAVITY_PAGES = [
  {
    platform: 'wx',
    url: 'https://rank.gravity-engine.com/',
    listMap: { bestseller: 'bestseller', popularity: 'popular', most_played: 'most_played' },
  },
  {
    platform: 'dy',
    url: 'https://rank.gravity-engine.com/douyin/day/',
    listMap: { bestseller: 'bestseller', popularity: 'popular' },
  },
];

const MOMO_LISTS = [
  { platform: 'wx', list: 'bestseller', url: 'https://www.momorank.com/rankings/bestseller' },
  { platform: 'wx', list: 'popular', url: 'https://www.momorank.com/rankings/popular' },
  { platform: 'wx', list: 'most_played', url: 'https://www.momorank.com/rankings/most_played' },
  { platform: 'dy', list: 'popular', url: 'https://www.momorank.com/douyin/rankings/popular' },
  { platform: 'dy', list: 'bestseller', url: 'https://www.momorank.com/douyin/rankings/bestseller' },
];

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

function cleanTitle(s) {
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

// ---------- 1. Chart Fetchers (Gravity Engine + MomoRank) ----------

function extractGravityInitialState(html) {
  const m = html.match(/<script[^>]*id="rank-initial-state"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function extractNextRscItems(html) {
  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)]
    .map(m => {
      try { return JSON.parse(`"${m[1]}"`); } catch { return ''; }
    })
    .join('');

  const idx = chunks.indexOf('"items":[{');
  if (idx < 0) return [];
  const start = chunks.indexOf('[', idx);
  if (start < 0) return [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = start;
  for (let i = start; i < chunks.length; i++) {
    const ch = chunks[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  try {
    const arr = JSON.parse(chunks.slice(start, end));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

// One row of a Gravity chart (same shape in the public page's initial state and in the signed-in API).
function addGravityItem(byKey, keyByName, platform, listKey, item, today) {
  const info = item?.app_info;
  const name = String(info?.app_name || '').trim();
  if (!name) return;
  const rawId = String(info.mini_app_id || info.app_id || `${platform}_${item.ranking}`).trim();
  const key = `${platform}:${rawId}`;
  const genreParts = [info.game_type_main_name, info.game_type_sub_name]
    .map(s => String(s ?? '').trim())
    .filter(s => s && !/^\d+$/.test(s));
  const genre = genreParts.length ? genreParts.join(' · ') : null;

  const prev = byKey.get(key) ?? {
    platform,
    id: rawId,
    name,
    name_en: null,
    publisher: info.publisher_name || null,
    genre,
    description: info.description || info.subtitle || null,
    icon: info.icon_url || '',
    first_seen: today,
    fresh: false,
    rising: false,
    ranks: [],
    apk: null,
    listings: [],
    lists: {},
    ios_detail: null,
  };

  if (!prev.genre && genre) prev.genre = genre;
  if (!prev.publisher && info.publisher_name) prev.publisher = info.publisher_name;
  if (!prev.description && (info.description || info.subtitle)) prev.description = info.description || info.subtitle;
  if (!prev.icon && info.icon_url) prev.icon = info.icon_url;

  const rank = Number(item.ranking);
  const change = typeof item.change === 'number' ? item.change : null;
  const firstMsg = String(item.change_label?.first_msg || '');
  const isFresh = firstMsg.includes('新上榜') || firstMsg.includes('新进');
  if (isFresh) prev.fresh = true;
  if (change != null && change >= 5) prev.rising = true;

  if (!prev.ranks.some(rk => rk.list === listKey)) {
    prev.ranks.push({ list: listKey, rank });
  }
  prev.lists[listKey] = {
    rank,
    change,
    fresh: isFresh,
    streak: 1,
    best: rank,
    points: [{ day: today, rank }],
  };

  byKey.set(key, prev);
  keyByName.set(`${platform}:${cleanTitle(name)}`, key);
}

// ---------- Gravity signed-in API (full top 100 instead of the public top 20) ----------
// Account in .env: GRAVITY_EMAIL + GRAVITY_PASSWORD once Gravity has opened the account,
// else GRAVITY_SESSION = the browser's localStorage "user" JSON (valid 7 days).

const GRAVITY_API = 'https://api-insight.gravity-engine.com';
const GRAVITY_GENRE = { wx: 'wx_minigame', dy: 'dy_minigame' };
const GRAVITY_TOP = 100;
const GRAVITY_PAGE_SIZE = 50;

const md5 = s => crypto.createHash('md5').update(s).digest('hex');

function tokenExpiry(authorization) {
  try {
    const payload = JSON.parse(Buffer.from(String(authorization).replace(/^Bearer\s+/i, '').split('.')[1], 'base64url').toString('utf8'));
    return payload.exp ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function gravitySessionFromEnv() {
  const raw = process.env.GRAVITY_SESSION;
  if (!raw) return { user: null, error: null };
  let user;
  try { user = JSON.parse(raw); } catch { return { user: null, error: 'GRAVITY_SESSION không phải JSON hợp lệ' }; }
  if (!user?.Authorization) return { user: null, error: 'GRAVITY_SESSION thiếu Authorization' };
  const exp = tokenExpiry(user.Authorization);
  if (exp && exp < Date.now() + 60_000) {
    return { user: null, error: `GRAVITY_SESSION hết hạn ${new Date(exp).toLocaleDateString('en-CA')}, copy lại từ trình duyệt` };
  }
  return { user, error: null };
}

async function gravityPasswordLogin() {
  const email = process.env.GRAVITY_EMAIL, password = process.env.GRAVITY_PASSWORD;
  if (!email || !password) return { user: null, error: null };
  try {
    const res = await fetch(`${GRAVITY_API}/account_center/api/v1/user_login/v2/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': UA, origin: 'https://rank.gravity-engine.com', referer: 'https://rank.gravity-engine.com/' },
      body: JSON.stringify({ action_type: 'email', username: email, password: md5(password), product_name: 'turbo', free_login_day: 7 }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json();
    if (json.code === 0 && json.data?.user?.Authorization) return { user: json.data.user, error: null };
    return { user: null, error: `Gravity login: ${json.msg || `code ${json.code}`}` };
  } catch (err) {
    return { user: null, error: `Gravity login: ${err.message}` };
  }
}

// A still-valid session first (no request), then the password login.
async function getGravityUser() {
  const fromEnv = gravitySessionFromEnv();
  if (fromEnv.user) return fromEnv;
  const login = await gravityPasswordLogin();
  if (login.user) return login;
  return { user: null, error: [fromEnv.error, login.error].filter(Boolean).join(' · ') || null };
}

// The rank API wants a signed body and answers AES-encrypted ({ text }) with a key built from the same nonce.
async function gravityRankPage(user, body) {
  const ts = Date.now();
  const nonce = 'etg' + crypto.randomBytes(3).toString('hex').slice(0, 5);
  const session = Buffer.from(nonce).toString('base64');
  const res = await fetch(`${GRAVITY_API}/apprank/api/v1/rank/list/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': UA,
      origin: 'https://rank.gravity-engine.com',
      referer: 'https://rank.gravity-engine.com/',
      Authorization: user.Authorization,
      Gravity_Id: String(user.id),
      gravity_Cid: String(user.company_id),
      gravity_Super: JSON.stringify(Boolean(user.is_superuser)),
      gravity_Email: String(user.email || ''),
      'gravity-timestamp': String(ts),
      'gravity-session': session,
      'gravity-signature': md5(String(ts).slice(3, 8) + '11' + session + JSON.stringify(body)),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Gravity API HTTP ${res.status}`);
  const json = await res.json();
  if (json.code !== 0) throw new Error(`Gravity API: ${json.msg || `code ${json.code}`}`);
  let data = json.data;
  if (data?.text) {
    const key = nonce + 'gv' + String(ts).slice(7, 11) + '00';
    const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null);
    data = JSON.parse(decipher.update(data.text, 'base64', 'utf8') + decipher.final('utf8'));
  }
  return data ?? {};
}

// Top 100 of one daily chart. Today's chart may not be out yet early in the (Beijing) morning: then yesterday's.
async function fetchGravityApiList(user, platform, rankType, today) {
  const yesterday = new Date(Date.now() - 864e5).toLocaleDateString('en-CA');
  for (const day of [today, yesterday]) {
    const rows = [];
    for (let page = 1; rows.length < GRAVITY_TOP; page++) {
      const data = await gravityRankPage(user, {
        page,
        page_size: GRAVITY_PAGE_SIZE,
        extra_fields: { change_label: true, app_genre_ranking: true },
        filters: [
          { field: 'stat_datetime', operator: 1, values: [day] },
          { field: 'period_type', operator: 1, values: ['day'] },
          { field: 'rank_type', operator: 1, values: [rankType] },
          { field: 'rank_genre', operator: 1, values: [GRAVITY_GENRE[platform]] },
        ],
      });
      const list = data.list ?? [];
      rows.push(...list);
      if (!list.length || page >= (data.page_info?.total_page ?? 1)) break;
    }
    if (rows.length) return { day, rows: rows.slice(0, GRAVITY_TOP) };
  }
  return { day: today, rows: [] };
}

async function fetchGravityPublicPage(src, today, byKey, keyByName, report) {
  try {
    const res = await fetch(src.url, {
      headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Gravity HTTP ${res.status}`);
    const html = await res.text();
    const state = extractGravityInitialState(html);
    if (!state?.ranks?.length) throw new Error('Gravity missing rank-initial-state');

    for (const r of state.ranks) {
      const listKey = src.listMap[r.type];
      if (!listKey) continue;
      const list = r.data?.list ?? [];
      report.push({ platform: src.platform, list: listKey, source: 'gravity', day: today, rows: list.length, error: null });
      for (const item of list) addGravityItem(byKey, keyByName, src.platform, listKey, item, today);
    }
  } catch (err) {
    for (const listKey of Object.values(src.listMap)) {
      report.push({ platform: src.platform, list: listKey, source: 'gravity', day: today, rows: 0, error: err.message });
    }
  }
}

async function fetchGravityCharts(today) {
  const byKey = new Map();
  const keyByName = new Map(); // `${platform}:${cleanTitle(name)}` -> key
  const report = [];
  const { user, error: authError } = await getGravityUser();

  await Promise.all(GRAVITY_PAGES.map(async src => {
    // Signed in: every list from the API, top 100. A platform whose lists all fail falls back to the public page.
    if (user) {
      const results = await Promise.all(Object.entries(src.listMap).map(async ([rankType, listKey]) => {
        try {
          return { listKey, ...(await fetchGravityApiList(user, src.platform, rankType, today)) };
        } catch (err) {
          return { listKey, day: today, rows: [], error: err.message };
        }
      }));
      if (results.some(r => r.rows.length)) {
        for (const r of results) {
          report.push({ platform: src.platform, list: r.listKey, source: 'gravity-api', day: r.day, rows: r.rows.length, error: r.error ?? (r.rows.length ? null : 'Gravity API: bảng trống') });
          for (const item of r.rows) addGravityItem(byKey, keyByName, src.platform, r.listKey, item, today);
        }
        return;
      }
      report.push({ platform: src.platform, list: 'API Gravity', source: 'gravity-api', day: today, rows: 0, error: results.find(r => r.error)?.error || 'Gravity API: không có dữ liệu' });
    } else if (authError) {
      report.push({ platform: src.platform, list: 'Đăng nhập Gravity', source: 'gravity-api', day: today, rows: 0, error: authError });
    }
    await fetchGravityPublicPage(src, today, byKey, keyByName, report);
  }));

  return { byKey, keyByName, report };
}

async function mergeMomoRankCharts(today, byKey, keyByName, report) {
  await Promise.all(MOMO_LISTS.map(async src => {
    try {
      const res = await fetch(src.url, {
        headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`MomoRank HTTP ${res.status}`);
      const html = await res.text();
      const items = extractNextRscItems(html);
      const hasGravity = report.some(r => r.platform === src.platform && r.list === src.list && r.rows > 0);
      if (!hasGravity) {
        report.push({ platform: src.platform, list: src.list, source: 'momorank', day: today, rows: items.length, error: null });
      }

      for (const it of items) {
        const name = String(it?.name || '').trim();
        if (!name) continue;
        const rawId = String(it.appId || `${src.platform}_${it.gameId || it.rank}`).replace(/^dy:/, '');
        const nameKey = `${src.platform}:${cleanTitle(name)}`;
        const key = keyByName.get(nameKey) || `${src.platform}:${rawId}`;

        const prev = byKey.get(key) ?? {
          platform: src.platform,
          id: rawId,
          name,
          name_en: null,
          publisher: it.publisher || null,
          genre: null,
          description: it.description || null,
          icon: it.iconUrl || '',
          first_seen: today,
          fresh: Boolean(it.isNew),
          rising: false,
          ranks: [],
          apk: null,
          listings: [],
          lists: {},
          ios_detail: null,
        };

        if (!prev.genre && it.category && it.category.length <= 16) prev.genre = it.category;
        if (!prev.description && it.category && it.category.length > 16) prev.description = it.category;
        if (!prev.icon && it.iconUrl) prev.icon = it.iconUrl;
        if (it.isNew) prev.fresh = true;

        // Only fill rank from MomoRank if Gravity did not already supply this chart list
        if (!prev.lists[src.list]) {
          const rank = Number(it.rank);
          const change = typeof it.rankChange === 'number' ? it.rankChange
            : (typeof it.previousRank === 'number' && typeof it.rank === 'number' ? it.previousRank - it.rank : null);
          if (change != null && change >= 5) prev.rising = true;
          if (!prev.ranks.some(rk => rk.list === src.list)) {
            prev.ranks.push({ list: src.list, rank });
          }
          prev.lists[src.list] = {
            rank,
            change,
            fresh: Boolean(it.isNew),
            streak: 1,
            best: rank,
            points: [{ day: today, rank }],
          };
        }

        byKey.set(key, prev);
        keyByName.set(nameKey, key);
      }
    } catch {
      // MomoRank is supplementary when Gravity succeeded
    }
  }));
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

/**
 * Fetches live WeChat & Douyin Mini-Game charts (Gravity Engine primary + MomoRank supplement).
 * Returns normalized records ready to enrich & upsert into `minigames`, plus per-list summary.
 */
export async function fetchMinigameCharts() {
  const today = new Date().toLocaleDateString('en-CA');
  const { byKey, keyByName, report } = await fetchGravityCharts(today);
  await mergeMomoRankCharts(today, byKey, keyByName, report);

  // Ensure every platform's expected list keys exist in `lists` so minigame-ui.js renders cleanly
  const expectedLists = {
    wx: ['bestseller', 'popular', 'most_played'],
    dy: ['bestseller', 'popular'],
  };
  const games = [...byKey.values()].map(g => {
    for (const l of expectedLists[g.platform]) {
      if (!g.lists[l]) {
        g.lists[l] = { rank: null, change: null, fresh: false, streak: 0, best: null, points: [] };
      }
    }
    g.ranks.sort((a, b) => a.rank - b.rank);
    return g;
  });

  return { day: today, games, report };
}
