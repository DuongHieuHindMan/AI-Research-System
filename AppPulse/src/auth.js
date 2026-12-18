import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { networkAllowed, parseAllowList } from './lib/netallow.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENV_PATH = path.join(__dirname, '..', '.env');

// Load simple KEY=VALUE pairs from .env without external dependencies
export function loadEnv() {
  if (!fs.existsSync(ENV_PATH)) return;
  for (const rawLine of fs.readFileSync(ENV_PATH, 'utf-8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnv();

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
`);

export const SESSION_COOKIE = 'apppulse_sid';
const SESSION_TTL_MS = 30 * 24 * 3600_000;

export function getGoogleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || '').trim() || null;
}

// OWNER_EMAIL holds one or more emails, separated by commas, semicolons or spaces: every one of them is an owner.
export function getOwnerEmails() {
  return String(process.env.OWNER_EMAIL || '').split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(s => s.includes('@'));
}

/** The first owner: the account a request from this machine acts as when nobody signed in on it. */
export function getOwnerEmail() {
  return getOwnerEmails()[0] ?? null;
}

export const isOwnerEmail = email => getOwnerEmails().includes(String(email ?? '').trim().toLowerCase());

/**
 * Owners are of two kinds: the emails OWNER_EMAIL lists, fixed (Admin Tools cannot untick them), and the accounts an
 * owner ticked Owner on in Admin Tools (users.owner). At start every listed email that has signed in before is
 * marked owner; nobody is unmarked, so an Owner ticked by hand outlives a restart.
 */
export function syncOwnersFromEnv() {
  const owners = getOwnerEmails();
  if (!owners.length) return;
  db.prepare(`UPDATE users SET owner = 1, admin = 1, allowed = 1 WHERE email IN (${owners.map(() => '?').join(',')})`).run(...owners);
}

export function getLanPasscode() {
  return (process.env.LAN_PASSCODE || '').trim() || null;
}

// The internal-network layer that comes before the Gmail step (see lib/netallow.js); read once, as .env is.
const NETWORK = parseAllowList(process.env.LAN_ALLOWED_IPS);
export const getNetworkAllowList = () => NETWORK;
export const isNetworkAllowed = req => networkAllowed(req, NETWORK.rules);

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

/**
 * True only when the request comes directly from this host machine (127.0.0.1 / ::1 / localhost)
 * and NOT through a reverse proxy / Cloudflare Tunnel.
 */
export function isLocalMachine(req, urlObj) {
  if (process.env.REQUIRE_AUTH_LOCAL === '1') return false;
  if (urlObj?.searchParams?.get('gate') === '1') return false;
  if (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']) return false;
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  const remote = req.socket?.remoteAddress || '';
  const isLoopbackAddr = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  const isLoopbackHost = host === 'localhost' || host === '127.0.0.1';
  return isLoopbackAddr && isLoopbackHost;
}

export function createSession(email) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare('INSERT INTO sessions (token, email, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, email.toLowerCase(), now.toISOString(), exp.toISOString());
  return token;
}

export function deleteSession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function sessionCookieHeader(req, token, clear = false) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.headers['cf-visitor']?.includes('"https"'));
  const parts = [
    `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const sess = db.prepare('SELECT email, expires_at FROM sessions WHERE token = ?').get(token);
  if (!sess) return null;
  if (Date.parse(sess.expires_at) < Date.now()) {
    deleteSession(token);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(sess.email);
  if (!user) return null;
  return {
    email: user.email,
    name: user.name,
    picture: user.picture,
    allowed: Boolean(user.allowed),
    admin: Boolean(user.admin),
    owner: Boolean(user.owner),
  };
}

/**
 * Resolves the effective auth context for any incoming HTTP request.
 * - On the host machine (localhost), the operator automatically has 'owner' access (matching original AppTNT).
 * - On any other machine (LAN IP, Cloudflare Tunnel, domain), the browser MUST sign in with an allowed Gmail.
 */
export function resolveAuth(req, urlObj) {
  const local = isLocalMachine(req, urlObj);
  const sessionUser = getSessionUser(req);

  if (local) {
    // On localhost: use signed-in session user if any, else default local owner
    const ownerEmail = getOwnerEmail() || 'owner@apppulse.local';
    if (sessionUser) {
      return { local: true, user: sessionUser, role: 'owner', allowed: true, turnedAway: false };
    }
    const localOwner = db.prepare('SELECT * FROM users WHERE email = ?').get(ownerEmail)
      || db.prepare('SELECT * FROM users WHERE owner = 1 LIMIT 1').get();
    return {
      local: true,
      user: localOwner ? { email: localOwner.email, name: localOwner.name, picture: localOwner.picture, allowed: true, admin: true, owner: true } : null,
      role: 'owner',
      allowed: true,
      turnedAway: false,
    };
  }

  // External / LAN / Domain visitor: MUST be signed in AND whitelisted (allowed=1 or owner=1)
  if (!sessionUser) {
    return { local: false, user: null, role: 'user', allowed: false, turnedAway: true };
  }
  const owner = Boolean(sessionUser.owner) || isOwnerEmail(sessionUser.email);
  const isAllowed = owner || Boolean(sessionUser.allowed);
  const role = owner ? 'owner' : sessionUser.admin && isAllowed ? 'admin' : 'user';
  return {
    local: false,
    user: sessionUser,
    role,
    allowed: isAllowed,
    turnedAway: !isAllowed,
  };
}

/**
 * Verifies a Google Identity Services ID token (JWT) via Google's official tokeninfo endpoint.
 */
export async function verifyGoogleCredential(credential) {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error('Server chưa cấu hình GOOGLE_CLIENT_ID trong file .env');
  if (!credential || typeof credential !== 'string') throw new Error('Thiếu mã xác thực Google');

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, {
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error_description || !data.email) {
    throw new Error('Token đăng nhập Google không hợp lệ hoặc đã hết hạn');
  }
  if (data.aud !== clientId) {
    throw new Error('Google Client ID không khớp cấu hình server');
  }
  if (data.email_verified !== 'true' && data.email_verified !== true) {
    throw new Error('Email Google chưa được xác minh');
  }
  return {
    email: String(data.email).trim().toLowerCase(),
    name: data.name || data.email.split('@')[0],
    picture: data.picture || null,
  };
}

/**
 * Records or updates a user login in SQLite without automatically granting `allowed` to strangers!
 * If the owner previously invited/added the email in Admin Tools -> Người dùng, `allowed` is preserved (1).
 * If the email is one of OWNER_EMAIL's in .env, it automatically gets owner=1, admin=1, allowed=1.
 */
export function recordUserLogin({ email, name, picture }) {
  const cleanEmail = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const isOwner = isOwnerEmail(cleanEmail);
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

  if (existing) {
    db.prepare(`
      UPDATE users
      SET name = COALESCE(NULLIF(?, ''), name),
          picture = COALESCE(?, picture),
          invited = 0,
          owner = CASE WHEN ? = 1 THEN 1 ELSE owner END,
          admin = CASE WHEN ? = 1 THEN 1 ELSE admin END,
          allowed = CASE WHEN ? = 1 THEN 1 ELSE allowed END,
          first_login = COALESCE(first_login, ?),
          last_login = ?
      WHERE email = ?
    `).run(name || '', picture || null, isOwner ? 1 : 0, isOwner ? 1 : 0, isOwner ? 1 : 0, nowIso, nowIso, cleanEmail);
  } else {
    db.prepare(`
      INSERT INTO users (email, name, picture, allowed, admin, owner, invited, first_login, last_login)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(cleanEmail, name || cleanEmail.split('@')[0], picture || null, isOwner ? 1 : 0, isOwner ? 1 : 0, isOwner ? 1 : 0, nowIso, nowIso);
  }
  return db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
}
