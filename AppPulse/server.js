import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compactMonthlyForList,
  DATA_DIR,
  db,
  ensureShareToken,
  getAppDetail,
  getDeveloper,
  getMe,
  getMeta,
  getSetting,
  listApps,
  listConsoleGames,
  listLinked,
  listMinigames,
  listSignals,
  listSteam,
  listTrends,
  listWaves,
  listWebGames,
  parseJson,
  rowToApp,
  setSetting,
  toFtsQuery,
} from './src/db.js';
import {
  createSession,
  deleteSession,
  getGoogleClientId,
  getLanPasscode,
  parseCookies,
  recordUserLogin,
  resolveAuth,
  SESSION_COOKIE,
  sessionCookieHeader,
  verifyGoogleCredential,
} from './src/auth.js';
import { seedDatabase } from './src/seed.js';
import { getDailyRefreshConfig, getScheduleConfig, rebuildPairsSignalsWavesAndLinks, runDailyRefreshIfDue, runFreeSourcesSync, runRealSync, runScheduledSyncsIfDue, syncState } from './src/sync.js';
import { lookupAppStoreBatch, lookupAppStoreDeveloper, searchAppStore } from './src/sources/appstore.js';
import { fetchGooglePlayDetail, searchGooglePlay } from './src/sources/googleplay.js';
import { fetchAppAdsTxt, fetchAppMagicInfo, fetchAppleAds, fetchSensorTowerBatch } from './src/sources/estimates.js';
import {
  fetchAndSaveSpyChart,
  fetchSpyAppById,
  fetchSpyCredits,
  fetchSpyDaily,
  fetchSpyMonthly,
  hasSpyApiKey,
  searchSpyApps,
} from './src/sources/appstorespy.js';
import { fetchSteamDetail } from './src/sources/steam.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const ICON_CACHE_DIR = path.join(DATA_DIR, 'icon-cache');
fs.mkdirSync(ICON_CACHE_DIR, { recursive: true });

const PORT = Number(process.env.PORT) || 3080;
const HOST = process.env.HOST || '0.0.0.0';

// One failed background job (sync, icon fetch, a dropped socket) must not take the whole site down: log it and keep serving.
process.on('uncaughtException', err => console.error(`[${new Date().toISOString()}] uncaughtException:`, err));
process.on('unhandledRejection', err => console.error(`[${new Date().toISOString()}] unhandledRejection:`, err));

// Ensure base users & settings exist on fresh DB
seedDatabase(false);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const liveVisitors = new Map();

function hashColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  const hue = Math.abs(h) % 360;
  return [`hsl(${hue}, 68%, 46%)`, `hsl(${(hue + 42) % 360}, 74%, 34%)`];
}

function generateLocalIcon(slug) {
  const [c1, c2] = hashColor(slug);
  const parts = slug.split('-').filter(Boolean);
  const initials = (parts.length >= 2 ? parts[0][0] + parts[1][0] : slug.slice(0, 2)).toUpperCase().replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="96" height="96" rx="22" fill="url(#g)"/>
    <circle cx="74" cy="22" r="24" fill="rgba(255,255,255,0.12)"/>
    <text x="48" y="59" text-anchor="middle" font-family="Fira Code, monospace" font-size="34" font-weight="700" fill="#ffffff">${initials}</text>
  </svg>`;
}

function generateMockScreenshot(slug, idx) {
  const [c1, c2] = hashColor(`${slug}-${idx}`);
  const title = slug.replace(/-/g, ' ').slice(0, 26).toUpperCase().replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c1}"/></linearGradient></defs>
    <rect width="640" height="360" fill="url(#bg)"/>
    <rect x="28" y="28" width="584" height="304" rx="16" fill="rgba(11,18,32,0.52)" stroke="rgba(255,255,255,0.16)"/>
    <text x="320" y="168" text-anchor="middle" font-family="Fira Code, monospace" font-size="26" font-weight="600" fill="#e2e8f0">${title}</text>
    <text x="320" y="206" text-anchor="middle" font-family="Fira Sans, sans-serif" font-size="16" fill="#93c5fd">Preview #${idx}</text>
  </svg>`;
}

async function serveGoogleIconProxy(res, host, token, size) {
  const isPcsb = host.endsWith('-pcsb');
  const realHost = isPcsb ? host.slice(0, -5) : host;
  const allowedSize = [48, 72, 160].includes(Number(size)) ? Number(size) : 72;
  const cacheFile = path.join(ICON_CACHE_DIR, `${host}_${token}_${allowedSize}.img`);
  if (fs.existsSync(cacheFile)) {
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' });
    fs.createReadStream(cacheFile).pipe(res);
    return;
  }
  const remoteUrl = isPcsb
    ? `https://${realHost}.googleusercontent.com/pcsb/${token}`
    : `https://${realHost}.googleusercontent.com/${token}=s${allowedSize}`;
  try {
    const r = await fetch(remoteUrl, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) { res.writeHead(r.status); return res.end(); }
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = r.headers.get('content-type') || 'image/png';
    fs.writeFile(cacheFile, buf, () => {});
    res.writeHead(200, { 'content-type': ct, 'cache-control': 'public, max-age=604800' });
    res.end(buf);
  } catch {
    res.writeHead(502);
    res.end();
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 2_000_000) { req.destroy(); reject(new Error('Payload too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, data, status = 200, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(data));
}

function sendText(res, text, contentType, status = 200, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-cache', ...extraHeaders });
  res.end(text);
}

function clientIp(req) {
  const forwarded = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || (req.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
}

function recordVisit(req, pathname, auth) {
  if (pathname.startsWith('/img/') || pathname.startsWith('/icon/') || pathname.startsWith('/media/')) return;
  const ip = clientIp(req);
  const ua = req.headers['user-agent'] || 'Unknown';
  const key = `${ip}|${ua.slice(0, 32)}`;
  const now = Date.now();
  const prev = liveVisitors.get(key) ?? {
    device: Buffer.from(key).toString('hex').slice(0, 12),
    ip,
    country: req.headers['cf-ipcountry'] || (auth.local ? 'LOCAL' : 'LAN'),
    home: auth.local || ip.startsWith('192.168.') || ip.startsWith('10.') || ip === '127.0.0.1',
    firstTime: false,
    firstVisit: now,
    hits: 0,
    accounts: new Set(),
  };
  prev.lastSeen = now;
  prev.hits += 1;
  prev.lastPage = pathname;
  prev.userAgent = ua;
  if (auth.user?.email) prev.accounts.add(auth.user.email);
  liveVisitors.set(key, prev);
}

function getAllUsersResponse() {
  const rows = db.prepare('SELECT * FROM users ORDER BY owner DESC, admin DESC, allowed DESC, email ASC').all();
  const favCounts = new Map(db.prepare('SELECT user_email, COUNT(*) AS n FROM favorites GROUP BY user_email').all().map(r => [r.user_email, r.n]));
  return {
    users: rows.map(u => ({
      email: u.email, name: u.name, allowed: Boolean(u.allowed), admin: Boolean(u.admin), owner: Boolean(u.owner),
      invited: Boolean(u.invited), firstLogin: u.first_login, lastLogin: u.last_login,
      saved: favCounts.get(u.email) ?? 0, devices: u.invited ? 0 : 1,
    })),
  };
}

function getTelegramState() {
  const cfg = getSetting('telegram', { ready: true, kinds: { game: true, app: false, mini: true, steam: false } });
  const chats = db.prepare('SELECT * FROM telegram_chats ORDER BY owner DESC, last_seen DESC').all().map(c => ({
    id: c.id, name: c.name, username: c.username, admin: Boolean(c.admin), owner: Boolean(c.owner),
    pending: Boolean(c.pending), lastSeen: c.last_seen,
  }));
  return { ready: Boolean(cfg.ready), kinds: cfg.kinds, chats };
}

function formatMonthlyPayload(monthly) {
  if (!monthly) {
    return { available: hasSpyApiKey(), fetchedAt: null, months: null, daily: [] };
  }
  let dailyPts = [];
  if (Array.isArray(monthly.daily)) {
    dailyPts = monthly.daily;
  } else if (monthly.daily?.ipd) {
    dailyPts = monthly.daily.ipd.map((ipd, i) => ({
      date: new Date(Date.parse(`${monthly.daily.start}T00:00:00Z`) + i * monthly.daily.step * 86_400_000).toISOString().slice(0, 10),
      ipd,
    }));
  }
  return {
    available: true,
    fetchedAt: monthly.fetchedAt ?? null,
    months: Array.isArray(monthly.months) ? monthly.months : null,
    daily: dailyPts,
  };
}

async function importRealApp(store, id, country = 'us', { admin = null, source = 'import' } = {}) {
  const existingRow = db.prepare('SELECT monthly_json, spy_json FROM apps WHERE store = ? AND id = ?').get(store, String(id));
  const prevMonthly = parseJson(existingRow?.monthly_json, null);
  const prevSpy = parseJson(existingRow?.spy_json, null);

  let detail;
  if (store === 'gp') {
    detail = await fetchGooglePlayDetail(id, country);
  } else {
    const map = await lookupAppStoreBatch([id], country);
    detail = map.get(String(id));
    if (!detail) throw new Error('Không tìm thấy game trên App Store');
  }
  const [stMap, spyData] = await Promise.all([
    fetchSensorTowerBatch(store, [id]),
    hasSpyApiKey()
      ? fetchSpyAppById(store, id, { country, source, admin }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const st = stMap.get(String(id)) || null;
  const website = detail.website_url || spyData?.website_url || st?.website_url || null;
  const appAds = website ? await fetchAppAdsTxt(website).catch(() => null) : null;
  const admob = appAds?.pubs?.length ? { pubs: appAds.pubs.map(p => ({ id: p, owner: detail.developer })), peers: [] } : null;
  const apk = appAds?.networks?.length ? { engine: null, networks: appAds.networks } : null;

  let monthly = prevMonthly;
  if (hasSpyApiKey() && !monthly?.months && (source === 'import' || source === 'refresh')) {
    const [fetchedMonthly, fetchedDaily] = await Promise.all([
      fetchSpyMonthly(store, id, { source, admin }).catch(() => null),
      store === 'gp' && (spyData?.downloads_daily ?? detail.downloads_daily ?? 0) > 0
        ? fetchSpyDaily(id, { source, admin }).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (fetchedMonthly || fetchedDaily) {
      monthly = {
        ...(prevMonthly ?? {}),
        fetchedAt: fetchedMonthly?.fetchedAt ?? fetchedDaily?.fetchedAt ?? new Date().toISOString(),
        ...(fetchedMonthly ? { months: fetchedMonthly.months } : {}),
        ...(fetchedDaily ? { daily: fetchedDaily.daily } : {}),
      };
    }
  }

  const rev = spyData?.revenue_month || st?.revenue || 0;
  const revLifetime = spyData?.revenue_lifetime || prevSpy?.revenue_lifetime || 0;
  const dl = spyData?.downloads_month || st?.downloads || 0;
  const dlExact = spyData?.downloads_exact ?? detail.downloads_exact ?? prevSpy?.downloads_exact ?? null;
  const dlLifetime = spyData?.downloads_lifetime ?? detail.downloads_lifetime ?? detail.installs ?? prevSpy?.downloads_lifetime ?? null;
  const dlDaily = spyData?.downloads_daily ?? detail.downloads_daily ?? prevSpy?.downloads_daily ?? null;
  const spy = {
    ...(prevSpy ?? {}),
    ...(spyData?.spy ?? {}),
    revenue_month: rev || null,
    downloads_month: dl || null,
    revenue_lifetime: revLifetime || null,
    downloads_exact: dlExact,
    downloads_lifetime: dlLifetime,
    downloads_daily: dlDaily,
    released: spyData?.released ?? detail.released ?? prevSpy?.released ?? null,
    size: spyData?.spy?.size ?? prevSpy?.size ?? null,
    ads: spyData?.spy?.ads ?? prevSpy?.ads ?? null,
  };

  db.prepare(`
    INSERT OR REPLACE INTO apps (
      store, id, kind, title, developer, developer_id, publisher_country, genre,
      categories_json, taxonomy_json, tags_json, icon, url, bundle_id, country,
      released, updated, version, score, ratings, ratings_per_day, ratings_method,
      reviews, price, offers_iap, iap_range, ad_supported, content_rating,
      installs, installs_text, downloads_exact, downloads_lifetime, downloads_daily,
      downloads_month, revenue_month, revenue_lifetime, monthly_json, detail_json, spy_json,
      admob_json, apk_json, sensortower_json, countries_json, fresh, fresh_latest, has_this_month
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, '{}', '[]', ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, 1, 1, ?
    )
  `).run(
    store, String(id), detail.kind || 'game', detail.title, detail.developer || '', detail.developer_id || null, st?.publisher_country || null, detail.genre || 'Other',
    JSON.stringify(detail.categories ?? []), detail.icon || spyData?.icon || st?.icon_url || '', detail.url || '', detail.bundle_id || String(id), country,
    detail.released || st?.release_date || spyData?.released || null, detail.updated || st?.updated_date || spyData?.updated || null, detail.version || spyData?.version || null,
    detail.score ?? st?.rating ?? spyData?.score ?? null, detail.ratings ?? st?.rating_count ?? spyData?.ratings ?? null, detail.ratings_per_day ?? null, detail.ratings_method ?? null,
    detail.reviews ?? spyData?.reviews ?? null, detail.price ?? 0, detail.offers_iap ? 1 : 0, detail.iap_range ?? null, detail.ad_supported ? 1 : 0, detail.content_rating ?? null,
    detail.installs ?? null, detail.installs_text ?? null, dlExact, dlLifetime, dlDaily,
    dl, rev, revLifetime, monthly ? JSON.stringify(monthly) : null, JSON.stringify({ ...(detail.detail ?? {}), websiteUrl: website }), JSON.stringify(spy),
    admob ? JSON.stringify(admob) : null, apk ? JSON.stringify(apk) : null, st ? JSON.stringify(st) : null,
    JSON.stringify([country]), (rev > 0 || dl > 0) ? 1 : 0
  );
  rebuildPairsSignalsWavesAndLinks();
  return getAppDetail(store, String(id));
}

function buildMePayload(auth) {
  const clientId = getGoogleClientId() || 'local-demo';
  const base = auth.user ? getMe(auth.user.email, clientId) : { clientId, role: 'user', user: null, favorites: [], playlists: [] };
  return {
    ...base,
    role: auth.role,
    allowed: auth.allowed,
    lanPasscodeRequired: Boolean(getLanPasscode()),
  };
}

async function handleApi(req, res, urlObj, auth) {
  const { pathname, searchParams } = urlObj;
  const method = req.method || 'GET';
  const userEmail = auth.user?.email || null;
  const isOwner = auth.role === 'owner';
  const isAdmin = auth.role === 'owner' || auth.role === 'admin';

  // Public auth endpoints (always accessible even when turnedAway)
  if (pathname === '/api/me' && method === 'GET') {
    return sendJson(res, buildMePayload(auth));
  }

  if (pathname === '/api/auth/google' && method === 'POST') {
    const { credential } = await readBody(req);
    try {
      let profile;
      if (!getGoogleClientId() && credential === 'local-demo-token' && auth.local) {
        profile = { email: 'owner@apppulse.local', name: 'Gplay Research Owner', picture: '/icon/local/owner-avatar.svg' };
      } else {
        profile = await verifyGoogleCredential(credential);
      }
      recordUserLogin(profile);
      const token = createSession(profile.email);
      const nextAuth = resolveAuth({ ...req, headers: { ...req.headers, cookie: `${SESSION_COOKIE}=${token}` } }, urlObj);
      return sendJson(res, buildMePayload(nextAuth), 200, { 'set-cookie': sessionCookieHeader(req, token) });
    } catch (err) {
      return sendJson(res, { error: err.message }, 401);
    }
  }

  // Internal LAN email sign-in: allowed ONLY on direct HTTP LAN (blocked on Cloudflare/HTTPS where real Google Sign-In is required)
  if (pathname === '/api/auth/lan' && method === 'POST') {
    const isProxiedOrHttps = Boolean(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-proto'] === 'https');
    if (isProxiedOrHttps) {
      return sendJson(res, { error: 'Vui lòng đăng nhập bằng nút Google trên domain HTTPS.' }, 403);
    }
    const { email, passcode } = await readBody(req);
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return sendJson(res, { error: 'Vui lòng nhập địa chỉ Gmail hợp lệ.' }, 400);
    }
    const reqPass = getLanPasscode();
    if (reqPass && String(passcode ?? '') !== reqPass) {
      return sendJson(res, { error: 'Mã truy cập nội bộ không đúng.' }, 401);
    }
    recordUserLogin({ email: cleanEmail, name: cleanEmail.split('@')[0], picture: null });
    const token = createSession(cleanEmail);
    const nextAuth = resolveAuth({ ...req, headers: { ...req.headers, cookie: `${SESSION_COOKIE}=${token}` } }, urlObj);
    return sendJson(res, buildMePayload(nextAuth), 200, { 'set-cookie': sessionCookieHeader(req, token) });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const cookies = parseCookies(req);
    deleteSession(cookies[SESSION_COOKIE]);
    return sendJson(
      res,
      { clientId: getGoogleClientId() || 'local-demo', role: 'user', user: null, favorites: [], playlists: [], allowed: false },
      200,
      { 'set-cookie': sessionCookieHeader(req, '', true) }
    );
  }

  // STRICT SERVER-SIDE GATE: block ALL data APIs unless signed in with an allowed Gmail
  if (auth.turnedAway) {
    return sendJson(res, { error: 'Cần đăng nhập bằng tài khoản được cấp quyền' }, 401);
  }

  // Meta & Main lists (allowed for all authorized users)
  if (pathname === '/api/meta' && method === 'GET') return sendJson(res, getMeta(syncState));
  if (pathname === '/api/apps' && method === 'GET') {
    const out = listApps(searchParams, userEmail);
    if (out.error) return sendJson(res, { error: out.error }, out.status ?? 400);
    return sendJson(res, out);
  }
  if (pathname === '/api/signals' && method === 'GET') return sendJson(res, listSignals(searchParams));
  if (pathname === '/api/waves' && method === 'GET') return sendJson(res, listWaves(searchParams.get('kind') === 'app' ? 'app' : 'game'));
  if (pathname === '/api/linked' && method === 'GET') return sendJson(res, listLinked());

  // Favorites, Playlists & Share
  if (pathname === '/api/favorites' && method === 'POST') {
    if (!userEmail) return sendJson(res, { error: 'Cần đăng nhập' }, 401);
    const { store, id, saved } = await readBody(req);
    if (saved) db.prepare('INSERT OR IGNORE INTO favorites (user_email, store, app_id, playlist_id) VALUES (?, ?, ?, NULL)').run(userEmail, store, id);
    else db.prepare('DELETE FROM favorites WHERE user_email = ? AND store = ? AND app_id = ?').run(userEmail, store, id);
    return sendJson(res, { ok: true });
  }
  if (pathname === '/api/playlists' && method === 'POST') {
    if (!userEmail) return sendJson(res, { error: 'Cần đăng nhập' }, 401);
    const body = await readBody(req);
    const kind = body.kind === 'app' ? 'app' : 'game';
    let createdId = null;
    if (body.action === 'create') {
      const name = String(body.name ?? '').trim();
      if (!name) return sendJson(res, { error: 'Tên playlist không được trống' }, 400);
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM playlists WHERE user_email = ? AND kind = ?').get(userEmail, kind).m;
      createdId = Number(db.prepare('INSERT INTO playlists (user_email, kind, name, sort_order) VALUES (?, ?, ?, ?)').run(userEmail, kind, name, maxOrder + 1).lastInsertRowid);
    } else if (body.action === 'rename') {
      db.prepare('UPDATE playlists SET name = ? WHERE id = ? AND user_email = ?').run(String(body.name ?? '').trim(), body.id, userEmail);
    } else if (body.action === 'delete') {
      db.prepare('UPDATE favorites SET playlist_id = NULL WHERE playlist_id = ? AND user_email = ?').run(body.id, userEmail);
      db.prepare('DELETE FROM playlists WHERE id = ? AND user_email = ?').run(body.id, userEmail);
    } else if (body.action === 'order' && Array.isArray(body.ids)) {
      body.ids.forEach((pid, i) => db.prepare('UPDATE playlists SET sort_order = ? WHERE id = ? AND user_email = ?').run(i + 1, pid, userEmail));
    } else if (body.action === 'move' && Array.isArray(body.keys)) {
      const targetPl = body.playlist ?? null;
      for (const k of body.keys) {
        const idx = k.indexOf(':');
        if (idx >= 0) db.prepare('UPDATE favorites SET playlist_id = ? WHERE user_email = ? AND store = ? AND app_id = ?').run(targetPl, userEmail, k.slice(0, idx), k.slice(idx + 1));
      }
    }
    const playlists = db.prepare('SELECT id, name, kind FROM playlists WHERE user_email = ? ORDER BY sort_order, id').all(userEmail);
    return sendJson(res, { id: createdId, playlists });
  }
  if (pathname === '/api/share' && method === 'POST') {
    if (!userEmail) return sendJson(res, { error: 'Cần đăng nhập' }, 401);
    const { renew } = await readBody(req);
    return sendJson(res, { token: ensureShareToken(userEmail, Boolean(renew)) });
  }

  if (pathname === '/api/apps/batch-monthly' && method === 'POST') {
    if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được lấy biểu đồ AppstoreSpy' }, 403);
    if (!hasSpyApiKey()) return sendJson(res, { error: 'Chưa cấu hình APPSTORESPY_API_KEY trong file .env' }, 400);
    const { items = [], includeDaily = true } = await readBody(req);
    const list = (Array.isArray(items) ? items : [])
      .filter(it => (it?.store === 'gp' || it?.store === 'ios') && it?.id)
      .slice(0, 30);
    const out = [];
    const errors = [];
    let idx = 0;
    let stopEarly = false;
    const workers = Array.from({ length: Math.min(2, list.length) }, async () => {
      while (idx < list.length && !stopEarly) {
        const it = list[idx++];
        try {
          const row = db.prepare('SELECT downloads_daily FROM apps WHERE store = ? AND id = ?').get(it.store, String(it.id));
          if (!row) continue;
          const withDaily = Boolean(includeDaily) && it.store === 'gp' && (row.downloads_daily ?? 0) > 0;
          const next = await fetchAndSaveSpyChart(it.store, String(it.id), {
            includeDaily: withDaily,
            source: 'detail',
            admin: userEmail,
          });
          out.push({ store: it.store, id: String(it.id), monthly: compactMonthlyForList(next) });
        } catch (err) {
          errors.push(`${it.store}:${it.id}: ${err.message}`);
          if (err.status === 402 || err.status === 403) stopEarly = true;
        }
      }
    });
    await Promise.all(workers);
    return sendJson(res, { rows: out, errors });
  }

  // App detail & live on-demand sources
  const appMatch = pathname.match(/^\/api\/apps\/(gp|ios)\/([^/]+)(?:\/([a-z-]+))?$/);
  if (appMatch) {
    const store = appMatch[1];
    const id = decodeURIComponent(appMatch[2]);
    const action = appMatch[3] || null;

    if (!action && method === 'GET') {
      let detail = getAppDetail(store, id);
      if (!detail) return sendJson(res, { error: 'Không tìm thấy game trong database' }, 404);
      // Lazy-load free store description & screenshots on first open for lightweight bulk-crawled rows
      const curD = detail.app.detail ?? {};
      if (!curD.description && !(curD.screenshots?.length)) {
        try {
          let live = null;
          if (store === 'gp') live = await fetchGooglePlayDetail(id, detail.app.country || 'us');
          else live = (await lookupAppStoreBatch([id], detail.app.country || 'us')).get(String(id)) || null;
          if (live?.detail) {
            const mergedDetail = { ...curD, ...live.detail, websiteUrl: live.website_url || curD.websiteUrl || null };
            db.prepare(`
              UPDATE apps SET
                detail_json = ?,
                icon = COALESCE(NULLIF(icon, ''), ?),
                version = COALESCE(version, ?),
                content_rating = COALESCE(content_rating, ?),
                iap_range = COALESCE(iap_range, ?)
              WHERE store = ? AND id = ?
            `).run(
              JSON.stringify(mergedDetail), live.icon || '', live.version || null,
              live.content_rating || null, live.iap_range || null, store, id
            );
            detail = getAppDetail(store, id);
          }
        } catch { /* keep existing lightweight metadata */ }
      }
      return sendJson(res, detail);
    }

    const row = db.prepare('SELECT * FROM apps WHERE store = ? AND id = ?').get(store, id);
    if (!row) return sendJson(res, { error: 'Không tìm thấy game' }, 404);
    const app = rowToApp(row);

    if (action === 'enrich') {
      if (method === 'GET' && app.enrich) return sendJson(res, app.enrich);
      if (method === 'GET') return sendJson(res, null);
      let similar = [];
      let moreByDeveloper = [];
      if (store === 'gp') {
        try {
          const live = await fetchGooglePlayDetail(id, app.country || 'us');
          const simIds = (live.similar ?? []).map(s => s.id).filter(Boolean);
          const trackedIds = simIds.length
            ? new Set(db.prepare(`SELECT id FROM apps WHERE store = 'gp' AND id IN (${simIds.map(() => '?').join(',')})`).all(...simIds).map(r => r.id))
            : new Set();
          similar = (live.similar ?? []).map(s => ({ ...s, tracked: trackedIds.has(s.id) }));
        } catch { /* fallback */ }
      } else if (app.developer_id) {
        try {
          const devApps = await lookupAppStoreDeveloper(app.developer_id, app.country || 'us');
          moreByDeveloper = devApps.filter(d => d.id !== id).slice(0, 8).map(d => ({ id: d.id, title: d.title, icon: d.icon }));
        } catch { /* ignore */ }
      }
      if (!similar.length) {
        similar = db.prepare('SELECT * FROM apps WHERE store = ? AND genre = ? AND id != ? ORDER BY revenue_month DESC LIMIT 6').all(store, app.genre, id).map(r => {
          const g = rowToApp(r);
          return { id: g.id, title: g.title, icon: g.icon, url: g.url, genre: g.genre, released: g.released, downloads_daily: g.downloads_daily, revenue_month: g.revenue_month, downloads_month: g.downloads_month, tracked: true };
        });
      }
      const enrich = { fetchedAt: new Date().toISOString(), size: app.detail?.sizeBytes ? `${Math.round(app.detail.sizeBytes / 1_048_576)} MB` : null, similar, moreByDeveloper };
      db.prepare('UPDATE apps SET enrich_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(enrich), store, id);
      return sendJson(res, enrich);
    }

    if (action === 'sensortower') {
      if (app.sensortower && Date.now() - Date.parse(app.sensortower.fetched_at || 0) < 24 * 3600_000) return sendJson(res, app.sensortower);
      const stMap = await fetchSensorTowerBatch(store, [id]);
      const st = stMap.get(id) ?? app.sensortower ?? null;
      if (st) {
        db.prepare('UPDATE apps SET sensortower_json = ?, revenue_month = COALESCE(?, revenue_month), downloads_month = COALESCE(?, downloads_month) WHERE store = ? AND id = ?')
          .run(JSON.stringify(st), st.revenue, st.downloads, store, id);
      }
      return sendJson(res, st);
    }

    if (action === 'appmagic') {
      if (app.appmagic && Date.now() - Date.parse(app.appmagic.fetched_at || 0) < 7 * 24 * 3600_000) return sendJson(res, app.appmagic);
      const am = await fetchAppMagicInfo(store, id, app.title);
      if (am) db.prepare('UPDATE apps SET appmagic_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(am), store, id);
      return sendJson(res, am);
    }

    if (action === 'apple-ads') {
      if (store !== 'ios') return sendJson(res, { found: false });
      if (app.appleAds && !app.appleAds.stale) return sendJson(res, app.appleAds);
      const ads = await fetchAppleAds(id, app.title);
      db.prepare('UPDATE apps SET apple_ads_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(ads), store, id);
      return sendJson(res, ads);
    }

    if (action === 'meta-ads') return sendJson(res, app.metaAds ?? { found: false });
    if (action === 'spy-monthly' || action === 'spy-daily' || action === 'spy-chart') {
      if (method === 'GET') {
        return sendJson(res, formatMonthlyPayload(app.monthly));
      }
      if (method === 'POST') {
        if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được lấy biểu đồ AppstoreSpy' }, 403);
        if (!hasSpyApiKey()) return sendJson(res, { error: 'Chưa cấu hình APPSTORESPY_API_KEY trong file .env' }, 400);
        try {
          const body = await readBody(req).catch(() => ({}));
          const force = Boolean(body?.force);
          let next;
          if (action === 'spy-chart') {
            next = await fetchAndSaveSpyChart(store, id, {
              includeDaily: (app.downloads_daily ?? app.spy?.downloads_daily ?? 0) > 0,
              force,
              source: 'detail',
              admin: userEmail,
            });
          } else if (action === 'spy-daily') {
            if (store !== 'gp') return sendJson(res, { error: 'Lượt tải ngày chỉ hỗ trợ Google Play' }, 400);
            const prev = app.monthly ?? {};
            const resDaily = await fetchSpyDaily(id, { source: 'detail', admin: userEmail });
            // `fetchedAt` dates the months' axis, so a daily-only fetch leaves it as it was.
            next = { ...prev, fetchedAt: prev.fetchedAt ?? resDaily.fetchedAt, daily: resDaily.daily, dailyFetchedAt: resDaily.fetchedAt };
            db.prepare('UPDATE apps SET monthly_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(next), store, id);
          } else {
            // Same rule as spy-chart: bought when missing or over a week old, otherwise read back from the database.
            next = await fetchAndSaveSpyChart(store, id, { includeDaily: false, source: 'detail', admin: userEmail });
          }
          return sendJson(res, formatMonthlyPayload(next));
        } catch (err) {
          return sendJson(res, { error: err.message }, err.status || 502);
        }
      }
    }

    if (action === 'developer') {
      const base = getDeveloper(store, id);
      if (store === 'ios' && app.developer_id) {
        try {
          const liveApps = await lookupAppStoreDeveloper(app.developer_id, app.country || 'us');
          const byId = new Map(base.games.map(g => [g.id, g]));
          for (const la of liveApps) {
            if (!byId.has(la.id)) base.games.push({ id: la.id, title: la.title, icon: la.icon, url: la.url, genre: la.genre, released: la.released, tracked: false });
          }
        } catch { /* ignore */ }
      }
      return sendJson(res, base);
    }

    if (action === 'refresh' && method === 'POST') {
      if (!isOwner) return sendJson(res, { error: 'Chỉ Owner được phép làm mới dữ liệu' }, 403);
      try { await importRealApp(store, id, app.country || 'us', { admin: userEmail, source: 'refresh' }); return sendJson(res, { ok: true, errors: [] }); }
      catch (err) { return sendJson(res, { ok: false, errors: [err.message] }); }
    }

    if (action === 'delete' && method === 'POST') {
      if (!isOwner) return sendJson(res, { error: 'Chỉ Owner được phép xoá game' }, 403);
      db.prepare('DELETE FROM apps WHERE store = ? AND id = ?').run(store, id);
      db.prepare('DELETE FROM pairs WHERE (gp_id = ? AND ? = "gp") OR (ios_id = ? AND ? = "ios")').run(id, store, id, store);
      return sendJson(res, { ok: true });
    }
  }

  // Admin+ Search & Track endpoints
  if (pathname === '/api/find' && method === 'GET') {
    const rawQ = (searchParams.get('q') ?? '').trim();
    const idMatch = rawQ.match(/[?&]id=([\w.]+)/) ?? rawQ.match(/\/id(\d+)/);
    const q = idMatch ? idMatch[1] : rawQ;
    const ql = q.toLowerCase();
    const exactRows = db.prepare(`
      SELECT store, id, title, developer, icon, released, revenue_month, downloads_month
      FROM apps WHERE id = ? LIMIT 4
    `).all(q);
    const fts = toFtsQuery(q);
    const ftsRows = fts
      ? db.prepare(`
          SELECT a.store, a.id, a.title, a.developer, a.icon, a.released, a.revenue_month, a.downloads_month
          FROM apps_fts f
          JOIN apps a ON a.rowid = f.rowid
          WHERE apps_fts MATCH ?
          ORDER BY a.revenue_month DESC, a.downloads_month DESC
          LIMIT 40
        `).all(fts)
      : [];
    const seen = new Set();
    const merged = [];
    for (const a of [...exactRows, ...ftsRows]) {
      const k = `${a.store}:${a.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push({
        store: a.store, id: a.id, title: a.title, developer: a.developer, icon: a.icon,
        released: a.released, revenue_month: a.revenue_month, downloads_month: a.downloads_month,
        exact: a.id.toLowerCase() === ql,
      });
      if (merged.length >= 40) break;
    }
    return sendJson(res, { q, rows: merged });
  }
  if (pathname === '/api/orb-find' && method === 'GET') return sendJson(res, { rows: [] });
  if (pathname === '/api/discover' && method === 'POST') {
    if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được tìm kiếm mở rộng' }, 403);
    const { name, ids, store, limit } = await readBody(req);
    const term = String(name || ids?.[0] || '').trim();
    if (!term) return sendJson(res, { rows: [] });
    let found = [];
    if (hasSpyApiKey()) {
      try {
        found = await searchSpyApps(store, { name, ids, limit: limit || 30, admin: userEmail });
      } catch {
        found = [];
      }
    }
    if (!found.length) {
      if (store === 'ios') {
        found = /^\d{6,}$/.test(term) ? [...(await lookupAppStoreBatch([term])).values()] : await searchAppStore(term, 'us', 15);
      } else {
        if (/^[a-z][\w.]*\.[\w.]+$/i.test(term)) { try { found = [await fetchGooglePlayDetail(term, 'us')]; } catch { found = []; } }
        else found = await searchGooglePlay(term, 'us');
      }
    }
    const foundIds = found.map(r => String(r.id)).filter(Boolean);
    const tracked = foundIds.length
      ? new Set(db.prepare(`SELECT id FROM apps WHERE store = ? AND id IN (${foundIds.map(() => '?').join(',')})`).all(store, ...foundIds).map(r => r.id))
      : new Set();
    return sendJson(res, { rows: found.map(r => ({ id: r.id, title: r.title, developer: r.developer, icon: r.icon, released: r.released || null, revenue_month: r.revenue_month || 0, downloads_month: r.downloads_month || 0, tracked: tracked.has(r.id) })) });
  }
  if ((pathname === '/api/discover/import' || pathname === '/api/track') && method === 'POST') {
    if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được thêm game' }, 403);
    const { store, id, country } = await readBody(req);
    try {
      const detail = await importRealApp(store, id, country || 'us', { admin: userEmail, source: 'import' });
      return sendJson(res, { ok: true, detailError: null, game: { ...detail.app, tracked: true } });
    } catch (err) {
      return sendJson(res, { ok: false, detailError: err.message, error: err.message }, pathname === '/api/track' ? 500 : 200);
    }
  }

  // Mini-games & Steam (read allowed for all authorized users)
  if (pathname === '/api/minigames' && method === 'GET') return sendJson(res, listMinigames(searchParams, userEmail));
  const miniMatch = pathname.match(/^\/api\/minigames\/(wx|dy)\/([^/]+)(?:\/(ios|unmatch))?$/);
  if (miniMatch) {
    const [, platform, rawId, sub] = miniMatch;
    const id = decodeURIComponent(rawId);
    const row = db.prepare('SELECT * FROM minigames WHERE platform = ? AND id = ?').get(platform, id);
    if (!row) return sendJson(res, { error: 'Không tìm thấy mini-game' }, 404);
    if (sub === 'ios') return sendJson(res, { ios: parseJson(row.ios_detail_json, null) });
    if (sub === 'unmatch' && method === 'POST') {
      if (!isOwner) return sendJson(res, { error: 'Chỉ Owner được phép sửa ghép cặp' }, 403);
      const { store, id: appId } = await readBody(req);
      const listings = parseJson(row.listings_json, []).filter(l => !(l.store === store && l.id === appId));
      db.prepare('INSERT OR IGNORE INTO minigame_unmatches (platform, mini_id, store, app_id) VALUES (?, ?, ?, ?)').run(platform, id, store, appId);
      db.prepare('UPDATE minigames SET listings_json = ? WHERE platform = ? AND id = ?').run(JSON.stringify(listings), platform, id);
      return sendJson(res, { ok: true });
    }
    return sendJson(res, {
      app: { platform: row.platform, id: row.id, name: row.name, nameEn: row.name_en, publisher: row.publisher, genre: row.genre, desc: row.description, icon: row.icon, first_seen: row.first_seen },
      lists: parseJson(row.lists_json, {}),
    });
  }

  if (pathname === '/api/steam' && method === 'GET') return sendJson(res, listSteam(searchParams));
  const steamMatch = pathname.match(/^\/api\/steam\/([^/]+)$/);
  if (steamMatch && method === 'GET') {
    const id = decodeURIComponent(steamMatch[1]);
    const r = db.prepare('SELECT * FROM steam_games WHERE id = ?').get(id);
    if (!r) return sendJson(res, { error: 'Không tìm thấy game Steam' }, 404);
    let tags = parseJson(r.tags_json, []);
    if (!tags.length) {
      const live = await fetchSteamDetail(id).catch(() => null);
      if (live?.tags?.length) { tags = live.tags; db.prepare('UPDATE steam_games SET tags_json = ? WHERE id = ?').run(JSON.stringify(tags), id); }
    }
    return sendJson(res, {
      id: r.id, title: r.title, developer: r.developer, capsule: r.capsule, hero: r.hero,
      released: r.released, price: r.price, review_summary: r.review_summary, review_tone: r.review_tone,
      review_count: r.review_count, tags, ccu: r.ccu, owners_est: r.owners_est,
      revenue_est: r.revenue_est, mobiles: parseJson(r.mobiles_json, []), ranks: parseJson(r.ranks_json, []),
      screenshots: parseJson(r.screenshots_json, []), description: r.description,
    });
  }

  // Web Games (read allowed for all authorized users)
  if (pathname === '/api/webgames' && method === 'GET') return sendJson(res, listWebGames(searchParams));
  const webMatch = pathname.match(/^\/api\/webgames\/([^/]+)$/);
  if (webMatch && method === 'GET') {
    const id = decodeURIComponent(webMatch[1]);
    const r = db.prepare('SELECT * FROM web_games WHERE id = ?').get(id);
    if (!r) return sendJson(res, { error: 'Không tìm thấy Web Game' }, 404);
    return sendJson(res, {
      id: r.id, source: r.source, title: r.title, developer: r.developer, genre: r.genre, platform: r.platform,
      thumbnail: r.thumbnail, play_url: r.play_url, store_url: r.store_url, released: r.released, rank: r.rank,
      tags: parseJson(r.tags_json, []), screenshots: parseJson(r.screenshots_json, []),
      description: r.description, mobiles: parseJson(r.mobiles_json, []),
    });
  }

  // Console Games: PlayStation, Xbox, Nintendo Switch
  if (pathname === '/api/console' && method === 'GET') return sendJson(res, listConsoleGames(searchParams));
  const consoleMatch = pathname.match(/^\/api\/console\/(ps|xbox|nintendo)\/([^/]+)$/);
  if (consoleMatch && method === 'GET') {
    const [, platform, rawId] = consoleMatch;
    const id = decodeURIComponent(rawId);
    const r = db.prepare('SELECT * FROM console_games WHERE platform = ? AND id = ?').get(platform, id);
    if (!r) return sendJson(res, { error: 'Không tìm thấy game Console' }, 404);
    return sendJson(res, {
      platform: r.platform, id: r.id, title: r.title, publisher: r.publisher, genre: r.genre,
      sub_platforms: parseJson(r.sub_platforms_json, []), cover: r.cover, hero: r.hero, released: r.released,
      price: r.price, base_price: r.base_price, discount_pct: r.discount_pct, currency: r.currency,
      score: r.score, ratings: r.ratings, rank: r.rank, chart: r.chart, store_url: r.store_url,
      tags: parseJson(r.tags_json, []), screenshots: parseJson(r.screenshots_json, []), description: r.description,
    });
  }

  // Google Trends & YouTube Gaming Videos
  if (pathname === '/api/trends' && method === 'GET') return sendJson(res, listTrends(searchParams));

  if (pathname === '/api/sync/free' && method === 'POST') {
    if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được làm mới nguồn miễn phí' }, 403);
    const body = await readBody(req);
    const sources = Array.isArray(body.sources) && body.sources.length ? body.sources : ['steam', 'mini', 'web', 'console', 'trends'];
    if (!syncState.running) {
      await runFreeSourcesSync({ sources });
    }
    return sendJson(res, syncState);
  }

  // OWNER-ONLY ADMIN ENDPOINTS
  if (!isOwner) return sendJson(res, { error: 'Chỉ Owner được phép truy cập tính năng này' }, 403);

  if (pathname === '/api/pair' && method === 'POST') {
    const { gp, ios } = await readBody(req);
    if (!gp || !ios) return sendJson(res, { error: 'Thiếu ID Google Play hoặc App Store' }, 400);
    db.prepare("INSERT OR REPLACE INTO pairs (gp_id, ios_id, status, pair_group) VALUES (?, ?, 'paired', 'near')").run(gp, ios);
    return sendJson(res, { ok: true });
  }
  if (pathname === '/api/split' && method === 'POST') {
    const { gp, ios } = await readBody(req);
    db.prepare("UPDATE pairs SET status = 'split' WHERE gp_id = ? AND ios_id = ?").run(gp, ios);
    return sendJson(res, { ok: true });
  }
  if (pathname === '/api/pair-check' && method === 'GET') {
    return sendJson(res, { rows: db.prepare("SELECT gp_id AS gp, ios_id AS ios, pair_group AS \"group\" FROM pairs WHERE status = 'candidate'").all() });
  }
  if (pathname === '/api/pair-check' && method === 'POST') {
    const { gp, ios, verdict } = await readBody(req);
    db.prepare('UPDATE pairs SET status = ? WHERE gp_id = ? AND ios_id = ?').run(verdict === 'pair' ? 'paired' : 'split', gp, ios);
    return sendJson(res, { ok: true });
  }
  if (pathname === '/api/pair-check/signals' && method === 'GET') return sendJson(res, { description: 0.35, screenshots: 1, studioPairs: 0 });

  const DEFAULT_SYNC_CFG = { game: true, app: true, mini: true, steam: true, web: true, console: true, trends: true, auto: 'off' };
  if (pathname === '/api/settings/sync' && method === 'GET') return sendJson(res, { ...DEFAULT_SYNC_CFG, ...getSetting('sync', DEFAULT_SYNC_CFG) });
  if (pathname === '/api/settings/sync' && method === 'POST') {
    const next = { ...DEFAULT_SYNC_CFG, ...getSetting('sync', DEFAULT_SYNC_CFG), ...(await readBody(req)) };
    setSetting('sync', next);
    return sendJson(res, next);
  }
  // The once-a-day refresh of Google Play daily installs (3 credits a game): on/off, games a day, credits kept back.
  if (pathname === '/api/settings/daily-refresh' && method === 'GET') return sendJson(res, getDailyRefreshConfig());
  if (pathname === '/api/settings/daily-refresh' && method === 'POST') {
    const b = await readBody(req);
    const cur = getDailyRefreshConfig();
    const num = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : d);
    const next = {
      ...cur,
      enabled: b.enabled == null ? cur.enabled : Boolean(b.enabled),
      limit: num(b.limit, 0, 300, cur.limit),
      minReserve: num(b.minReserve, 0, 1_000_000, cur.minReserve),
      hour: num(b.hour, 0, 23, cur.hour),
    };
    setSetting('daily_refresh', next);
    return sendJson(res, next);
  }
  // The sync schedule: on/off, hour, AppstoreSpy and chart cycles, credits kept back, countries; plus when each job last ran.
  if (pathname === '/api/settings/schedule' && method === 'GET') return sendJson(res, getScheduleConfig());
  if (pathname === '/api/settings/schedule' && method === 'POST') {
    const b = await readBody(req);
    const cur = getScheduleConfig();
    const num = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : d);
    const countries = Array.isArray(b.countries) ? b.countries.map(c => String(c).toLowerCase()).filter(c => /^[a-z]{2}$/.test(c)) : null;
    const next = {
      ...cur,
      enabled: b.enabled == null ? cur.enabled : Boolean(b.enabled),
      hour: num(b.hour, 0, 23, cur.hour),
      spyEveryDays: num(b.spyEveryDays, 1, 90, cur.spyEveryDays),
      monthlyEveryDays: num(b.monthlyEveryDays, 7, 120, cur.monthlyEveryDays),
      monthlyLimit: num(b.monthlyLimit, 0, 500, cur.monthlyLimit),
      minReserve: num(b.minReserve, 0, 1_000_000, cur.minReserve),
      countries: countries?.length ? countries : cur.countries,
    };
    setSetting('schedule', next);
    return sendJson(res, next);
  }
  if (pathname === '/api/sync' && method === 'GET') return sendJson(res, syncState);
  if (pathname === '/api/sync' && method === 'POST') {
    const body = await readBody(req);
    if (!syncState.running) {
      runRealSync({
        countries: Array.isArray(body.countries) && body.countries.length ? body.countries : ['us'],
        stores: Array.isArray(body.stores) && body.stores.length ? body.stores : ['gp', 'ios'],
        limitPerChart: 35,
        source: body.source === 'orb' ? 'orb' : 'spy',
      }).catch(err => console.error('Real sync error:', err));
    }
    return sendJson(res, syncState);
  }
  if (pathname === '/api/sync/history' && method === 'GET') {
    const runs = db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 30').all().map(r => ({
      id: r.id, started_at: r.started_at, finished_at: r.finished_at,
      options: parseJson(r.options_json, {}), result: parseJson(r.result_json, null), errors: r.errors, error: r.error,
    }));
    return sendJson(res, { runs });
  }

  if (pathname === '/api/spy/credits' && method === 'GET') {
    const data = await fetchSpyCredits({ fresh: searchParams.get('fresh') === '1' });
    return sendJson(res, data);
  }
  if (pathname === '/api/spy/credits/log' && method === 'GET') return sendJson(res, { rows: db.prepare('SELECT * FROM credit_log ORDER BY id DESC LIMIT 100').all() });
  if (pathname === '/api/visitors' && method === 'GET') {
    const activeMinutes = 5;
    const cutoff = Date.now() - activeMinutes * 60_000;
    const visitors = [...liveVisitors.values()].map(v => ({ ...v, accounts: [...v.accounts], active: v.lastSeen >= cutoff })).sort((a, b) => b.lastSeen - a.lastSeen);
    return sendJson(res, { activeMinutes, active: visitors.filter(v => v.active).length, home: '127.0.0.1', visitors });
  }
  if (pathname === '/api/users' && method === 'GET') return sendJson(res, getAllUsersResponse());
  const userAction = pathname.match(/^\/api\/users\/(add|remove|allowed|admin)$/);
  if (userAction && method === 'POST') {
    const act = userAction[1];
    const body = await readBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) return sendJson(res, { error: 'Email không hợp lệ' }, 400);
    if (act === 'add') db.prepare('INSERT OR IGNORE INTO users (email, allowed, admin, owner, invited) VALUES (?, 1, 0, 0, 1)').run(email);
    else if (act === 'remove') db.prepare('DELETE FROM users WHERE email = ? AND owner = 0').run(email);
    else if (act === 'allowed') {
      const on = body.allowed ? 1 : 0;
      db.prepare('UPDATE users SET allowed = ?, admin = CASE WHEN ? = 0 THEN 0 ELSE admin END WHERE email = ? AND owner = 0').run(on, on, email);
    } else if (act === 'admin') {
      const on = body.admin ? 1 : 0;
      db.prepare('UPDATE users SET admin = ?, allowed = CASE WHEN ? = 1 THEN 1 ELSE allowed END WHERE email = ? AND owner = 0').run(on, on, email);
    }
    return sendJson(res, getAllUsersResponse());
  }
  if (pathname === '/api/visits' && method === 'GET') {
    const visits = db.prepare('SELECT * FROM visits ORDER BY id DESC LIMIT 100').all().map(v => ({
      day: v.day, device: v.device, ip: v.ip, country: v.country, accounts: parseJson(v.accounts_json, []),
      firstVisit: v.first_visit, lastSeen: v.last_seen, hits: v.hits, lastPage: v.last_page,
    }));
    return sendJson(res, { days: 30, visits });
  }
  if (pathname === '/api/telegram' && method === 'GET') return sendJson(res, getTelegramState());
  if (pathname === '/api/telegram' && method === 'POST') {
    const body = await readBody(req);
    const cfg = getSetting('telegram', { ready: true, kinds: { game: true, app: false, mini: true, steam: false } });
    if (body.invite) {
      const handle = String(body.invite).replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '').trim();
      if (handle) db.prepare('INSERT OR REPLACE INTO telegram_chats (id, name, username, admin, owner, pending, last_seen) VALUES (?, ?, ?, 1, 0, 1, ?)').run(`pending:${handle}`, null, handle, new Date().toISOString());
    } else if (body.uninvite) db.prepare('DELETE FROM telegram_chats WHERE username = ? AND pending = 1').run(body.uninvite);
    else if (body.admin) db.prepare('UPDATE telegram_chats SET admin = ? WHERE id = ? AND owner = 0').run(body.admin.on ? 1 : 0, body.admin.id);
    else { cfg.kinds = { ...cfg.kinds, ...body }; setSetting('telegram', cfg); }
    return sendJson(res, getTelegramState());
  }
  if (pathname === '/api/telegram/log' && method === 'GET') return sendJson(res, { rows: db.prepare('SELECT * FROM telegram_log ORDER BY id DESC LIMIT 100').all() });
  if (pathname === '/api/telegram/link' && method === 'POST') return sendJson(res, { ok: true });

  return sendJson(res, { error: `Not found: ${pathname}` }, 404);
}

const PUBLIC_GATE_ASSETS = new Set(['/styles.css', '/gate.js']);

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const { pathname } = urlObj;
    const auth = resolveAuth(req, urlObj);
    recordVisit(req, pathname, auth);

    if (pathname.startsWith('/api/')) return await handleApi(req, res, urlObj, auth);

    // Serve root HTML: gate.html if turnedAway (not signed in or Gmail not allowed), else index.html
    if (pathname === '/' || pathname === '/index.html') {
      if (auth.turnedAway) {
        return sendText(res, fs.readFileSync(path.join(PUBLIC_DIR, 'gate.html'), 'utf-8'), 'text/html; charset=utf-8');
      }
      const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf-8').replace('__ROLE__', auth.role);
      return sendText(res, html, 'text/html; charset=utf-8');
    }

    // While turned away, ONLY serve styles.css and gate.js (never leak app.js / icons / screenshots)
    if (auth.turnedAway && !PUBLIC_GATE_ASSETS.has(pathname)) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Unauthorized');
    }

    const gpIcon = pathname.match(/^\/icon\/(lh3|play-lh(?:-pcsb)?)\/([\w-]+)\/(\d+)\.png$/);
    if (gpIcon) return await serveGoogleIconProxy(res, gpIcon[1], gpIcon[2], gpIcon[3]);

    const iconMatch = pathname.match(/^\/icon\/local\/([a-z0-9-]+)\.svg$/i);
    if (iconMatch) return sendText(res, generateLocalIcon(iconMatch[1]), 'image/svg+xml');

    const shotMatch = pathname.match(/^\/media\/shot\/([a-z0-9-]+)\/(\d+)\.svg$/i);
    if (shotMatch) return sendText(res, generateMockScreenshot(shotMatch[1], shotMatch[2]), 'image/svg+xml');

    const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, safePath);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error(err);
    sendJson(res, { error: err.message || 'Internal Server Error' }, 500);
  }
});

function getLanIps() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
    }
  }
  return ips;
}

// A listen failure (port taken) exits so the launcher can retry, instead of hanging with no server.
server.on('error', err => {
  console.error(`[${new Date().toISOString()}] Server error:`, err.message);
  if (!server.listening) process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Gplay Research running locally at: http://127.0.0.1:${PORT}/ (Owner mode)`);
  console.log(`AppstoreSpy API: ${hasSpyApiKey() ? 'ACTIVE (APPSTORESPY_API_KEY loaded)' : 'OFF (chưa điền APPSTORESPY_API_KEY trong .env)'}`);
  for (const ip of getLanIps()) {
    console.log(`Gplay Research LAN access (Gmail Gate active): http://${ip}:${PORT}/`);
  }
  // Daily installs are refreshed at most once a day (see runDailyRefreshIfDue); opening pages never triggers it.
  const dailyCfg = getDailyRefreshConfig();
  console.log(`Daily installs refresh: ${dailyCfg.enabled ? `ON, ${dailyCfg.limit} games/day after ${dailyCfg.hour}:00, keeps ${dailyCfg.minReserve} credits` : 'OFF'} (last run ${dailyCfg.lastRun ?? 'never'})`);
  setTimeout(() => runDailyRefreshIfDue(), 60_000);
  setInterval(() => runDailyRefreshIfDue(), 30 * 60_000);
  // Scheduled syncs (see runScheduledSyncsIfDue): free sources daily, AppstoreSpy every 3 days, 12-month charts monthly.
  const sched = getScheduleConfig();
  console.log(`Scheduled sync: ${sched.enabled ? `ON after ${sched.hour}:00 · free daily · AppstoreSpy every ${sched.spyEveryDays}d (${sched.countries.join(',')}) · charts every ${sched.monthlyEveryDays}d, ${sched.monthlyLimit} apps · keeps ${sched.minReserve} credits` : 'OFF'} (last free ${sched.lastFree ?? 'never'}, spy ${sched.lastSpy ?? 'never'}, charts ${sched.lastMonthly ?? 'never'})`);
  setTimeout(() => runScheduledSyncsIfDue(), 90_000);
  setInterval(() => runScheduledSyncsIfDue(), 30 * 60_000);
});
