// AppGrowing (paid) over its MCP endpoint (JSON-RPC over HTTP, SSE answers), OPTIONAL: needs APPGROWING_API_KEY in .env;
// APPGROWING_REGION = cn (default, tool searchMaterials) | global (tool searchAdCreatives, purpose 1 = games).
// UNTESTED LIVE: written from the vendor's documented shape (tests/fixtures/ads/appgrowing-*.json). Every returned item costs
// 100 points of the plan, so the knob below defaults to 1 page and the source does not run at all without the key.
// This is the only source that can label a creative "playable" (the global format list names it).
import { dayOf, daysBetween, disabledResult, hasEnv, intEnv, UA } from '../util.js';

// ---- knobs (env overrides) ----
const PAGES_PER_SYNC = intEnv('APPPULSE_ADS_APPGROWING_PAGES', 1); // 1 page = 100 items = 100 points... per item, see vendor pricing
const ENDPOINT = { cn: 'https://api-appgrowing-cn.youcloud.com/mcp', global: 'https://api-appgrowing-global.youcloud.com/mcp' };

// mtype codes of AppGrowing creatives (cn filter) / creative.type (global).
const MTYPE = { 101: 'image', 102: 'image', 103: 'gif', 104: 'carousel', 105: 'carousel', 201: 'video', 202: 'video', 203: 'video', 301: 'html' };
const byExt = p => (/\.(mp4|mov|m4v|webm)(\?|$)/i.test(p) ? 'video' : /\.gif(\?|$)/i.test(p) ? 'gif' : /\.(jpe?g|png|webp)(\?|$)/i.test(p) ? 'image' : /\.html?(\?|$)/i.test(p) ? 'html' : 'unknown');

/** Reads `data: {...}` frames of an SSE body (or a plain JSON body) and returns the last JSON-RPC message. */
export function parseRpc(text) {
  const frames = text.includes('data:') ? text.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean) : [text.trim()];
  let msg = null;
  for (const f of frames) { try { msg = JSON.parse(f); } catch { /* keep scanning */ } }
  if (!msg) throw new Error('AppGrowing: phản hồi MCP không đọc được (đổi định dạng?)');
  if (msg.error) throw new Error(`AppGrowing: ${msg.error.message ?? JSON.stringify(msg.error).slice(0, 120)}`);
  if (msg.result?.isError) throw new Error(`AppGrowing: ${String(msg.result.content?.[0]?.text ?? 'lỗi').slice(0, 160)}`);
  return msg.result;
}

/** tools/call result -> the parsed payload (structuredContent, else the JSON text of the first content block). */
export function payload(result) {
  if (result?.structuredContent) return result.structuredContent;
  const t = result?.content?.find(c => c.type === 'text')?.text;
  try { return JSON.parse(t); } catch { throw new Error('AppGrowing: nội dung tool không phải JSON (đổi định dạng?)'); }
}

// The list of { material } objects: documented at data.domesticMaterialList.data (cn); searched for elsewhere (global).
function findList(o, depth = 0) {
  if (Array.isArray(o)) return o.length && o.every(x => x && typeof x === 'object' && 'material' in x) ? o : null;
  if (!o || typeof o !== 'object' || depth > 5) return null;
  for (const v of Object.values(o)) { const r = findList(v, depth + 1); if (r) return r; }
  return null;
}

/** One searchMaterials / searchAdCreatives payload -> creative rows. Throws when no list of { material } is there. */
export function parse(json, region = 'cn') {
  const list = json?.data?.domesticMaterialList?.data ?? findList(json);
  if (!Array.isArray(list)) throw new Error('AppGrowing: không thấy danh sách mẫu quảng cáo (đổi định dạng?)');
  return list.map(it => {
    const m = it.material;
    if (!m?.id) throw new Error('AppGrowing: mẫu thiếu id (đổi định dạng?)');
    const res = m.creative?.resource ?? [];
    const formats = (m.format ?? []).map(f => f?.name).filter(Boolean);
    const type = formats.some(n => /playable|试玩/i.test(n)) ? 'playable'
      : MTYPE[Number(m.mtype ?? m.creative?.type)] ?? byExt(res[0]?.path ?? '');
    const first = dayOf(m.startDate), last = dayOf(m.endDate) ?? first;
    const name = m.campaign?.find(c => c?.name)?.name ?? '';
    const imp = Number(m.impression_inc_2y);
    return {
      id: `appgrowing:${m.id}`, source: 'appgrowing', type,
      advertiser: name, advertiser_id: String(m.campaign?.[0]?.id ?? ''), game: name,
      text: m.creative?.slogan ?? '', thumb_url: res[0]?.poster || (type === 'image' || type === 'gif' ? res[0]?.path ?? '' : ''), preview_url: res[0]?.path ?? '', landing_url: '',
      page_url: '', media: [m.media, m.platform].filter(Boolean).map(String), regions: [],
      first_seen: first, last_seen: last, days_running: m.duration != null ? Number(m.duration) : daysBetween(first, last),
      impressions: Number.isFinite(imp) && imp > 0 ? imp : null,
      impressions_label: imp > 0 ? `~${imp.toLocaleString('en-US')} lượt hiển thị (2 năm)` : '', impressions_kind: imp > 0 ? 'estimate' : '',
      extra: { region, formats, score: m.material_score ?? null, ads: m.cnt_ad_id ?? null, campaigns: m.campaign ?? [] },
    };
  });
}

async function call(url, key, body, session) {
  const r = await fetch(url, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
    headers: { 'user-agent': UA, 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}`, ...(session ? { 'mcp-session-id': session } : {}) },
  });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`AppGrowing: HTTP ${r.status}`), { status: r.status });
  return { text, session: r.headers.get('mcp-session-id') };
}

export default {
  id: 'appgrowing',
  label: 'AppGrowing (trả phí)',
  order: 30,
  needsKey: ['APPGROWING_API_KEY'],
  timeoutMs: 120000,
  async fetch() {
    if (!hasEnv('APPGROWING_API_KEY')) return disabledResult('AppGrowing', this.needsKey);
    const key = process.env.APPGROWING_API_KEY.trim();
    const region = (process.env.APPGROWING_REGION || 'cn').trim().toLowerCase() === 'global' ? 'global' : 'cn';
    const url = ENDPOINT[region];
    const init = await call(url, key, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'apppulse', version: '1' } } });
    parseRpc(init.text);
    await call(url, key, { jsonrpc: '2.0', method: 'notifications/initialized' }, init.session).catch(() => {});
    const items = [];
    for (let page = 1; page <= PAGES_PER_SYNC; page++) {
      const args = region === 'cn' ? { page, order: 'max_dt_desc' } : { page, purpose: 1 };
      const res = await call(url, key, { jsonrpc: '2.0', id: 10 + page, method: 'tools/call', params: { name: region === 'cn' ? 'searchMaterials' : 'searchAdCreatives', arguments: args } }, init.session);
      const rows = parse(payload(parseRpc(res.text)), region);
      items.push(...rows);
      if (!rows.length) break;
    }
    return { items, covered: [], report: [{ source: `AppGrowing (${region})`, count: items.length, error: null, note: `~${items.length * 100} điểm` }] };
  },
};
