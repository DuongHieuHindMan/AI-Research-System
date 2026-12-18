import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  db,
  ensureShareToken,
  getMe,
  getMeta,
  getSetting,
  parseJson,
  setSetting,
} from './src/db.js';
import {
  createSession,
  deleteSession,
  getGoogleClientId,
  getLanPasscode,
  getNetworkAllowList,
  isNetworkAllowed,
  isOwnerEmail,
  parseCookies,
  recordUserLogin,
  resolveAuth,
  SESSION_COOKIE,
  sessionCookieHeader,
  syncOwnersFromEnv,
  verifyGoogleCredential,
} from './src/auth.js';
import { seedDatabase } from './src/seed.js';
import { runFreeSourcesSync, runRealSync, syncState } from './src/sync.js';
import { getDailyRefreshConfig, getScheduleConfig, runDailyRefreshIfDue, runScheduledSyncsIfDue } from './src/schedule.js';
import { loadPlatforms, platforms } from './src/core/registry.js';
import { dispatchPlatformRoute, manifest } from './src/core/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const ICON_CACHE_DIR = path.join(DATA_DIR, 'icon-cache');
fs.mkdirSync(ICON_CACHE_DIR, { recursive: true });

const PORT = Number(process.env.PORT) || 3080;
const HOST = process.env.HOST || '0.0.0.0';

// One failed background job (sync, icon fetch, a dropped socket) must not take the whole site down: log it and keep serving.
process.on('uncaughtException', err => console.error(`[${new Date().toISOString()}] uncaughtException:`, err));
process.on('unhandledRejection', err => console.error(`[${new Date().toISOString()}] unhandledRejection:`, err));

// Platform modules create their tables, so they load before seeding.
await loadPlatforms();
// Ensure base users & settings exist on fresh DB
seedDatabase(false);
// Owners are whoever OWNER_EMAIL lists (one or more emails); the users table follows it on every start.
syncOwnersFromEnv();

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

// `envOwner`: listed in OWNER_EMAIL, so its Owner tick is fixed; `self`: the account asking, which cannot untick itself.
function getAllUsersResponse(selfEmail = null) {
  const rows = db.prepare('SELECT * FROM users ORDER BY owner DESC, admin DESC, allowed DESC, email ASC').all();
  const favCounts = new Map(db.prepare('SELECT user_email, COUNT(*) AS n FROM favorites GROUP BY user_email').all().map(r => [r.user_email, r.n]));
  return {
    users: rows.map(u => ({
      email: u.email, name: u.name, allowed: Boolean(u.allowed), admin: Boolean(u.admin), owner: Boolean(u.owner),
      envOwner: isOwnerEmail(u.email), self: Boolean(selfEmail) && u.email === selfEmail,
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
    // The internal passcode guards Owner accounts only: a regular user or an admin signs in with the Gmail alone
    // (the IP layer has already let the machine in). The form shows the passcode field once this answers needPasscode.
    // With no LAN_PASSCODE set an Owner cannot sign in over the LAN at all: the account is never let in on the Gmail alone.
    const reqPass = getLanPasscode();
    const ownerAccount = isOwnerEmail(cleanEmail) || Boolean(db.prepare('SELECT owner FROM users WHERE email = ?').get(cleanEmail)?.owner);
    if (ownerAccount) {
      if (!reqPass) return sendJson(res, { error: 'Tài khoản Owner cần mã truy cập nội bộ, nhưng server chưa đặt LAN_PASSCODE trong .env. Đặt mã rồi khởi động lại server.' }, 403);
      if (!String(passcode ?? '')) return sendJson(res, { error: 'Tài khoản Owner: nhập thêm mã truy cập nội bộ.', needPasscode: true }, 401);
      if (String(passcode) !== reqPass) return sendJson(res, { error: 'Mã truy cập nội bộ không đúng.', needPasscode: true }, 401);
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

  // Meta (allowed for all authorized users); the lists themselves are routes of the platform modules
  if (pathname === '/api/meta' && method === 'GET') return sendJson(res, getMeta(syncState));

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

  // Platform modules (src/modules/*) answer their own routes; read routes are open to all authorized users.
  if (pathname === '/api/platforms' && method === 'GET') return sendJson(res, manifest());
  const json = (body, status = 200) => sendJson(res, body, status);
  if (await dispatchPlatformRoute({ req, res, pathname, method, searchParams, auth, userEmail, isOwner, isAdmin, readBody: () => readBody(req), json })) return;

  if (pathname === '/api/sync/free' && method === 'POST') {
    if (!isAdmin) return sendJson(res, { error: 'Chỉ Admin trở lên được làm mới nguồn miễn phí' }, 403);
    const body = await readBody(req);
    // No list given = every free platform module (runFreeSourcesSync's default).
    const sources = Array.isArray(body.sources) && body.sources.length ? body.sources : undefined;
    if (!syncState.running) {
      await runFreeSourcesSync({ sources });
    }
    return sendJson(res, syncState);
  }

  // OWNER-ONLY ADMIN ENDPOINTS
  if (!isOwner) return sendJson(res, { error: 'Chỉ Owner được phép truy cập tính năng này' }, 403);

  // game and app, then every syncable platform module (same rule as the manifest's `syncable`).
  const DEFAULT_SYNC_CFG = { game: true, app: true, ...Object.fromEntries(platforms().filter(p => p.sources.length && p.free !== false).map(p => [p.id, true])), auto: 'off' };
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
      // Options go to the platforms' own sync.run as they are; an empty list means that platform's default.
      const list = v => (Array.isArray(v) && v.length ? v : undefined);
      runRealSync({ countries: list(body.countries), stores: list(body.stores), limitPerChart: 35, source: body.source })
        .catch(err => console.error('Real sync error:', err));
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

  if (pathname === '/api/visitors' && method === 'GET') {
    const activeMinutes = 5;
    const cutoff = Date.now() - activeMinutes * 60_000;
    const visitors = [...liveVisitors.values()].map(v => ({ ...v, accounts: [...v.accounts], active: v.lastSeen >= cutoff })).sort((a, b) => b.lastSeen - a.lastSeen);
    return sendJson(res, { activeMinutes, active: visitors.filter(v => v.active).length, home: '127.0.0.1', visitors });
  }
  if (pathname === '/api/users' && method === 'GET') return sendJson(res, getAllUsersResponse(userEmail));
  const userAction = pathname.match(/^\/api\/users\/(add|remove|allowed|admin|owner)$/);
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
    } else if (act === 'owner') {
      // Owner by hand, like Admin: ticking makes the account owner (and admin, allowed); unticking leaves it admin.
      // The emails OWNER_EMAIL lists stay owners whatever is ticked, and nobody unticks their own Owner.
      const on = body.owner ? 1 : 0;
      if (isOwnerEmail(email)) return sendJson(res, { error: 'Email này là Owner trong file .env: sửa OWNER_EMAIL trong .env để đổi.' }, 400);
      if (!on && email === userEmail) return sendJson(res, { error: 'Không thể tự bỏ quyền Owner của chính mình.' }, 400);
      if (on) db.prepare('UPDATE users SET owner = 1, admin = 1, allowed = 1 WHERE email = ?').run(email);
      else db.prepare('UPDATE users SET owner = 0 WHERE email = ?').run(email);
    }
    return sendJson(res, getAllUsersResponse(userEmail));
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

// Shown to a machine outside the internal network: it never reaches the Gmail step, nor any file of the app.
function sendNetworkDenied(res, pathname, ip) {
  if (pathname.startsWith('/api/')) {
    return sendJson(res, { error: `Máy ${ip} không nằm trong mạng nội bộ được phép truy cập.` }, 403);
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  return sendText(res, `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gplay Research</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;text-align:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;padding:16px">
<h1 style="font-size:20px;margin:0">Không truy cập được từ mạng này</h1>
<p style="margin:0;color:#94a3b8">Máy của bạn (${esc(ip)}) không nằm trong mạng nội bộ được phép. Hãy kết nối vào mạng công ty rồi thử lại.</p>
</body></html>`, 'text/html; charset=utf-8', 403);
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const { pathname } = urlObj;
    // Layer 1, before anything else: a machine connected straight to the server must be on the internal network.
    if (!isNetworkAllowed(req)) {
      return sendNetworkDenied(res, pathname, (req.socket?.remoteAddress || '').replace(/^::ffff:/, ''));
    }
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
  for (const p of platforms()) for (const line of p.startupLog?.() ?? []) console.log(line);
  for (const ip of getLanIps()) {
    console.log(`Gplay Research LAN access (Gmail Gate active): http://${ip}:${PORT}/`);
  }
  const net = getNetworkAllowList();
  console.log(getLanPasscode() ? 'LAN passcode for Owner accounts: SET' : 'LAN passcode for Owner accounts: NOT SET (Owner accounts cannot sign in over the LAN)');
  console.log(`LAN IP allow list${net.usingDefault ? ' (default: private ranges)' : ''}: ${net.rules.map(r => r.entry).join(', ') || 'none (LAN closed)'}`);
  if (net.invalid.length) console.warn(`LAN_ALLOWED_IPS: ignored invalid entries: ${net.invalid.join(', ')}`);
  // Daily installs are refreshed at most once a day (see runDailyRefreshIfDue); opening pages never triggers it.
  const dailyCfg = getDailyRefreshConfig();
  console.log(`Daily installs refresh: ${dailyCfg.enabled ? `ON, ${dailyCfg.limit} games/day after ${dailyCfg.hour}:00, keeps ${dailyCfg.minReserve} credits` : 'OFF'} (last run ${dailyCfg.lastRun ?? 'never'})`);
  setTimeout(() => runDailyRefreshIfDue(), 60_000);
  setInterval(() => runDailyRefreshIfDue(), 30 * 60_000);
  // Scheduled syncs (see runScheduledSyncsIfDue): free sources daily, AppstoreSpy every 3 days, 12-month charts monthly.
  const sched = getScheduleConfig();
  console.log(`Scheduled sync: ${sched.enabled ? `ON after ${sched.hour}:00 · free daily · AppstoreSpy every ${sched.spyEveryDays}d (${sched.countries.join(',')}) · charts every ${sched.monthlyEveryDays}d, ${sched.monthlyLimit} apps · keeps ${sched.minReserve} credits` : 'OFF'} (last free ${sched.lastFree ?? 'never'}, spy ${sched.lastSpy ?? 'never'}, charts ${sched.lastMonthly ?? 'never'})`);
  setTimeout(() => runScheduledSyncsIfDue(), 90_000);
  setInterval(() => runScheduledSyncsIfDue(), 5 * 60_000); // every 5 minutes, so a 6:00 schedule starts by 6:05
});
