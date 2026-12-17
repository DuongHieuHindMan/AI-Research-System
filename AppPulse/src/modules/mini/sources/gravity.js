// Gravity Engine rankings (primary chart source). Items are flat chart rows: one per game per list.
// With a Gravity account in .env the charts come from the signed-in API (top 100), else from the public page (top 20).
import crypto from 'node:crypto';
import { GRAVITY_PAGES, UA, chartHeaders, today } from '../util.js';

function extractInitialState(html) {
  const m = html.match(/<script[^>]*id="rank-initial-state"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

// One row of a Gravity chart (same shape in the public page's initial state and in the signed-in API). null = no name.
function toItem(platform, list, item) {
  const info = item?.app_info;
  const name = String(info?.app_name || '').trim();
  if (!name) return null;
  const genreParts = [info.game_type_main_name, info.game_type_sub_name]
    .map(s => String(s ?? '').trim())
    .filter(s => s && !/^\d+$/.test(s));
  const firstMsg = String(item.change_label?.first_msg || '');
  return {
    src: 'gravity',
    platform,
    list,
    id: String(info.mini_app_id || info.app_id || `${platform}_${item.ranking}`).trim(),
    name,
    publisher: info.publisher_name || null,
    genre: genreParts.length ? genreParts.join(' · ') : null,
    description: info.description || info.subtitle || null,
    icon: info.icon_url || '',
    rank: Number(item.ranking),
    change: typeof item.change === 'number' ? item.change : null,
    fresh: firstMsg.includes('新上榜') || firstMsg.includes('新进'),
  };
}

async function fetchPage(src) {
  const res = await fetch(src.url, { headers: chartHeaders, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Gravity HTTP ${res.status}`);
  const state = extractInitialState(await res.text());
  if (!state?.ranks?.length) throw new Error('Gravity missing rank-initial-state');
  const items = [];
  const report = [];
  for (const r of state.ranks) {
    const list = src.listMap[r.type];
    if (!list) continue;
    const rows = r.data?.list ?? [];
    report.push({ platform: src.platform, list, rows: rows.length, error: null });
    for (const item of rows) {
      const it = toItem(src.platform, list, item);
      if (it) items.push(it);
    }
  }
  return { items, report };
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
async function fetchGravityApiList(user, platform, rankType, day0) {
  const yesterday = new Date(Date.now() - 864e5).toLocaleDateString('en-CA');
  for (const day of [day0, yesterday]) {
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
  return { day: day0, rows: [] };
}

// Signed in: every list of the page from the API, top 100. A platform whose lists all fail falls back to the public page.
async function fetchPlatform(src, user, authError, day) {
  const items = [];
  const report = [];
  if (user) {
    const results = await Promise.all(Object.entries(src.listMap).map(async ([rankType, list]) => {
      try {
        return { list, ...(await fetchGravityApiList(user, src.platform, rankType, day)) };
      } catch (err) {
        return { list, day, rows: [], error: err.message };
      }
    }));
    if (results.some(r => r.rows.length)) {
      for (const r of results) {
        report.push({ platform: src.platform, list: r.list, source: 'gravity-api', day: r.day, rows: r.rows.length, error: r.error ?? (r.rows.length ? null : 'Gravity API: bảng trống') });
        for (const item of r.rows) {
          const it = toItem(src.platform, r.list, item);
          if (it) items.push(it);
        }
      }
      return { items, report };
    }
    report.push({ platform: src.platform, list: 'API Gravity', source: 'gravity-api', day, rows: 0, error: results.find(r => r.error)?.error || 'Gravity API: không có dữ liệu' });
  } else if (authError) {
    report.push({ platform: src.platform, list: 'Đăng nhập Gravity', source: 'gravity-api', day, rows: 0, error: authError });
  }
  const page = await fetchPage(src).catch(err => ({
    items: [],
    report: Object.values(src.listMap).map(list => ({ platform: src.platform, list, rows: 0, error: err.message })),
  }));
  return { items: [...items, ...page.items], report: [...report, ...page.report] };
}

export default {
  id: 'gravity',
  label: 'Gravity Engine',
  order: 10,
  // A failing page (WeChat or Douyin) is reported per list; the source itself fails only when every page fails.
  async fetch() {
    const day = today();
    const { user, error: authError } = await getGravityUser();
    const pages = await Promise.all(GRAVITY_PAGES.map(src => fetchPlatform(src, user, authError, day)));
    const report = pages.flatMap(p => p.report);
    if (report.every(r => r.error)) throw new Error(report[0].error);
    return { items: pages.flatMap(p => p.items), metrics: [], report };
  },
};
