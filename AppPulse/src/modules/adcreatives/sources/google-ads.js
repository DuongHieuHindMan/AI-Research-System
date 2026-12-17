// Google Ads Transparency Center, keyless: the site's own JSON RPC (POST /anji/_/rpc/SearchService/*, form body f.req=<JSON>).
// robots.txt of the host answers 404 (no rules). Publishers come from our own tables (mobile / Steam / console / web); for each one
// SearchSuggestions resolves the advertiser account(s), SearchCreatives lists its creatives (type 1 text, 2 image, 3 video).
// Google shows no game title, impressions or per-creative region in this list: those stay empty, never guessed.
// Each sync reads the PUBLISHERS never read or read longest ago (cursor in ads_state), so repeated syncs cover the whole list.
// An advertiser account is kept only when it has creatives SERVED ON GOOGLE PLAY (the site's own "surface" filter, query field 14,
// enum PLAY=1 MAPS=2 SEARCH=3 SHOPPING=4 YOUTUBE=5, read from the site's main.dart.js): exact-name matching alone kept shops that share
// a studio's name (a knife-sharpener "Nebula Studio LLC" had 138 rows). YouTube is not used: that shop runs YouTube ads too.
// Manual fixes: setting `source:adcreatives/google-ads` = { "allow": ["AR…"], "block": ["AR…"] } (advertiser ids).
// Transport: curl (curl.exe) by default, because Google answered Node's TLS client with a CAPTCHA / HTTP 429 while curl kept working;
// APPPULSE_ADS_GOOGLE_CLIENT=node uses fetch. Both have a timeout and report HTTP 429 as an error with status 429.
import { execFile } from 'node:child_process';
import { dayOf, daysBetween, intEnv, nameKey, postForm, publishers, sleep, UA } from '../util.js';
import { getState } from '../state.js';

// ---- knobs (env overrides) ----
const PUBLISHERS_PER_SYNC = intEnv('APPPULSE_ADS_GOOGLE_PUBLISHERS', 12); // publishers read per sync
const PAGES_PER_ADVERTISER = intEnv('APPPULSE_ADS_GOOGLE_PAGES', 1);      // 1 page = up to PAGE_SIZE newest creatives of an account
const PAGE_SIZE = 100;
const ACCOUNTS_PER_PUBLISHER = 3;  // accounts with the same name (a company has several: per country / legal entity)
const GAP_MS = intEnv('APPPULSE_ADS_GOOGLE_GAP_MS', 2000);
const BUDGET_MS = intEnv('APPPULSE_ADS_GOOGLE_BUDGET_MS', 200000);        // stop reading further publishers after this, keep the rows read
const RPC = 'https://adstransparency.google.com/anji/_/rpc/SearchService';
const HEAD = { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://adstransparency.google.com', referer: 'https://adstransparency.google.com/' };

const TYPE_OF = { 1: 'text', 2: 'image', 3: 'video' };

const SURFACE_PLAY = 1;
const CURL = process.env.APPPULSE_CURL || (process.platform === 'win32' ? 'curl.exe' : 'curl');

// POST through curl: body then a final line with the HTTP status; a non-200 or non-JSON answer (the CAPTCHA page) is an error.
function curlPost(url, body) {
  const args = ['-s', '-m', '30', '-A', UA, ...Object.entries(HEAD).flatMap(([k, v]) => ['-H', `${k}: ${v}`]), '--data-raw', body, '-w', '\n%{http_code}', url];
  return new Promise((resolve, reject) => {
    execFile(CURL, args, { maxBuffer: 50e6, timeout: 40000, windowsHide: true }, (err, out) => {
      if (err) return reject(new Error(`curl: ${err.code === 'ENOENT' ? `không tìm thấy ${CURL}` : err.message.slice(0, 120)}`));
      const cut = out.lastIndexOf('\n');
      const status = Number(out.slice(cut + 1));
      if (status !== 200) return reject(Object.assign(new Error(`HTTP ${status}`), { status }));
      try { resolve(JSON.parse(out.slice(0, cut))); } catch { reject(new Error('phản hồi không phải JSON (site đổi định dạng?)')); }
    });
  });
}

const rpc = (method, obj) => {
  const body = `f.req=${encodeURIComponent(JSON.stringify(obj))}`;
  const url = `${RPC}/${method}?authuser=`;
  return process.env.APPPULSE_ADS_GOOGLE_CLIENT === 'node' ? postForm(url, body, { headers: HEAD }) : curlPost(url, body);
};
export const _curlPost = curlPost; // for the offline test of the error mapping

const creativesQuery = (id, cursor, surface) => ({ 2: PAGE_SIZE, 3: { 12: { 1: '', 2: true }, 13: { 1: [id] }, ...(surface ? { 14: [surface] } : {}) }, ...(cursor ? { 4: cursor } : {}), 7: { 1: 1 } });

function check(json, what) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error(`Google Ads Transparency: ${what} không đúng định dạng (site đổi RPC?)`);
  if (json['1'] == null && typeof json['2'] === 'string' && /Exception/.test(json['2'])) { // an error answer; on a page answer "2" is the next cursor
    throw new Error(`Google Ads Transparency: ${what}: ${json['2'].slice(0, 120)}`);
  }
}

/** SearchSuggestions response -> advertiser accounts [{ id, name, country, ads }] (domain suggestions are ignored). */
export function parseSuggestions(json) {
  check(json, 'SearchSuggestions');
  if (json['1'] != null && !Array.isArray(json['1'])) throw new Error('Google Ads Transparency: SearchSuggestions thiếu danh sách (site đổi RPC?)');
  return (json['1'] ?? []).filter(x => x?.['1']?.['2']).map(x => ({
    id: x['1']['2'], name: x['1']['1'] ?? '', country: x['1']['3'] ?? '', ads: Number(x['1']['4']?.['2']?.['2']) || 0,
  }));
}

/** The accounts that really are this publisher: exact name key first; else a whole-word prefix (names of 6+ letters only). */
export function pickAdvertisers(accounts, pubKey) {
  const exact = accounts.filter(a => nameKey(a.name) === pubKey);
  const near = exact.length || pubKey.length < 6 ? exact : accounts.filter(a => (nameKey(a.name) + ' ').startsWith(`${pubKey} `));
  return near.filter(a => a.ads > 0).sort((a, b) => b.ads - a.ads).slice(0, ACCOUNTS_PER_PUBLISHER);
}

const IMG = /<img[^>]+src="([^"]+)"/i;

/** Creative (type + thumbnail) from the variant block the RPC sends: "1" = rendered by script (no direct image), "3" = inline HTML. */
function render(c) {
  const fmt = TYPE_OF[c['4']];
  if (!fmt) throw new Error(`Google Ads Transparency: loại mẫu lạ (${c['4']}) — site đổi RPC?`);
  const v = c['3'] ?? {};
  const html = v['3']?.['2'];
  if (typeof html === 'string') {
    const m = html.match(IMG);
    if (m) return { type: fmt, thumb: m[1] };
    return { type: 'html', thumb: '' }; // iframe / script creative (HTML5, rich media)
  }
  return { type: fmt, thumb: '' }; // script-rendered preview: only the Transparency page can show it
}

/** SearchCreatives response -> { items, cursor, total }. `{}` is a legitimate empty answer. */
export function parseCreatives(json, advertiserOf = {}) {
  check(json, 'SearchCreatives');
  if (json['1'] != null && !Array.isArray(json['1'])) throw new Error('Google Ads Transparency: SearchCreatives thiếu danh sách (site đổi RPC?)');
  const items = (json['1'] ?? []).map(c => {
    if (!c?.['1'] || !c['2']) throw new Error('Google Ads Transparency: mẫu thiếu id (site đổi RPC?)');
    const { type, thumb } = render(c);
    const first = dayOf(c['6']?.['1']);
    const last = dayOf(c['7']?.['1']);
    return {
      id: `google-ads:${c['2']}`, source: 'google-ads', type,
      advertiser: c['12'] ?? advertiserOf[c['1']] ?? '', advertiser_id: c['1'], game: '', text: '',
      thumb_url: thumb, preview_url: thumb, landing_url: '',
      page_url: `https://adstransparency.google.com/advertiser/${c['1']}/creative/${c['2']}?region=anywhere`,
      media: ['Google Ads'], regions: [], first_seen: first, last_seen: last, days_running: daysBetween(first, last),
      impressions: null, impressions_label: '', impressions_kind: '', extra: {},
    };
  });
  return { items, cursor: json['2'] || null, total: Number(json['4']) || items.length };
}

const PLAY_REASON = 'không có mẫu nào chạy trên Google Play (chỉ Search/YouTube/Shopping…) — không phải quảng cáo game';

/**
 * One advertiser account: its creatives served on Google Play, up to PAGES_PER_ADVERTISER pages.
 * No Play creative -> { kept: false } unless the account is on the allow list (then every surface is read). Counts requests in `n`.
 */
export async function readAccount(account, { allow = [], n = { requests: 0 } } = {}) {
  const read = async surface => {
    const rows = [];
    let cursor = null;
    for (let page = 0; page < PAGES_PER_ADVERTISER; page++) {
      const out = parseCreatives(await rpc('SearchCreatives', creativesQuery(account.id, cursor, surface)));
      n.requests++; await sleep(GAP_MS);
      rows.push(...out.items);
      cursor = out.cursor;
      if (!cursor || !out.items.length) break;
    }
    return rows;
  };
  let rows = await read(SURFACE_PLAY), surface = 'play';
  if (!rows.length && allow.includes(account.id)) { rows = await read(null); surface = 'all'; } // allowed by hand: every surface
  for (const it of rows) it.extra.surface = surface;
  return { kept: rows.length > 0, reason: rows.length ? '' : PLAY_REASON, items: rows };
}

export default {
  id: 'google-ads',
  label: 'Google Ads Transparency',
  order: 10,
  timeoutMs: 280000,
  async fetch({ db, settings = {} }) {
    const allow = settings.allow ?? [], block = settings.block ?? [];
    const state = getState(db, 'google-ads');
    const now = new Date().toISOString();
    const todo = publishers(db)
      .sort((a, b) => (state[a.key]?.t ?? '') < (state[b.key]?.t ?? '') ? -1 : (state[a.key]?.t ?? '') > (state[b.key]?.t ?? '') ? 1 : b.games - a.games)
      .slice(0, PUBLISHERS_PER_SYNC);
    if (!todo.length) return { items: [], report: [{ source: 'Google Ads Transparency', count: 0, error: null, note: 'chưa có nhà phát hành game nào trong DB' }] };
    const t0 = Date.now();
    const items = [], covered = [], report = [], rejected = [];
    const n = { requests: 0 };
    let kept = 0, failed = 0, lastError = '';
    for (const pub of todo) {
      if (Date.now() - t0 > BUDGET_MS) { report.push({ source: 'Google Ads Transparency', count: 0, error: null, note: `hết ngân sách thời gian, ${todo.indexOf(pub)}/${todo.length} nhà phát hành` }); break; }
      try {
        const prev = state[pub.key];
        const recheck = !prev || prev.ids?.length || !prev.rejected?.length || Date.now() - Date.parse(prev.t) > 14 * 86400e3; // a publisher whose accounts were all rejected waits 14 days
        let accounts = prev?.ids?.length ? prev.ids.map(id => ({ id, name: prev.name })) : [];
        if (recheck && !accounts.length) {
          const sug = parseSuggestions(await rpc('SearchSuggestions', { 1: pub.name.replace(/\s+/g, ' '), 2: 10, 3: 10 }));
          n.requests++; await sleep(GAP_MS);
          accounts = pickAdvertisers(sug, pub.key);
        }
        const keptIds = [], rej = [];
        const got = [];
        for (const a of accounts) {
          if (block.includes(a.id)) { rej.push({ id: a.id, name: a.name, reason: 'trong danh sách chặn (block)' }); continue; }
          const r = await readAccount(a, { allow, n });
          if (r.kept) { keptIds.push(a.id); covered.push(a.id); got.push(...r.items); kept++; } else rej.push({ id: a.id, name: a.name, reason: r.reason });
        }
        for (const it of got) it.extra.publisher = pub.name;
        items.push(...got);
        for (const r of rej) { rejected.push({ publisher: pub.name, ...r }); report.push({ source: `Google Ads · ${pub.name}`, count: 0, error: null, note: `loại ${r.name} (${r.id}): ${r.reason}` }); }
        state[pub.key] = { t: recheck ? now : prev.t, ids: keptIds, name: pub.name, n: got.length, rejected: rej.length ? rej : (recheck ? [] : prev.rejected) };
      } catch (err) {
        failed++; lastError = err.message;
        report.push({ source: `Google Ads · ${pub.name}`, count: 0, error: err.message });
        if (err.status === 429 || err.status === 403) break; // rate limited: keep what is read, try again next sync
      }
    }
    if (!items.length && failed) throw new Error(lastError);
    report.unshift({ source: 'Google Ads Transparency', count: items.length, error: null, note: `${kept} tài khoản giữ, ${rejected.length} loại · ${n.requests} request · ${Math.round((Date.now() - t0) / 1000)}s` });
    return { items, covered, rejected, state: { key: 'google-ads', value: state }, report };
  },
};
