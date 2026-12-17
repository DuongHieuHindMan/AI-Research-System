// Meta Ad Library API (graph.facebook.com/<ver>/ads_archive), OPTIONAL: needs META_AD_LIBRARY_TOKEN in .env (an access token of an
// identity-verified Facebook account). Without it the source is "disabled", not an error. UNTESTED LIVE: written from the documented
// response shape (tests/fixtures/ads/meta-ads.json). Only ads delivered to the EU / UK come back in full, hence the country knob.
// Never scrapes facebook.com/ads/library. The API has no creative-type field, so every row is type "unknown" (the real type is only
// in the snapshot page); `ad_snapshot_url` carries the access token and is therefore never stored.
import { dayOf, daysBetween, disabledResult, getJson, hasEnv, intEnv, nameKey, publishers, sleep } from '../util.js';
import { getState } from '../state.js';

// ---- knobs (env overrides) ----
const VERSION = process.env.APPPULSE_ADS_META_VERSION || 'v21.0';
const COUNTRIES = (process.env.APPPULSE_ADS_META_COUNTRIES || 'GB,DE,FR,ES,IT,NL,PL,SE').split(',').map(s => s.trim()).filter(Boolean);
const PUBLISHERS_PER_SYNC = intEnv('APPPULSE_ADS_META_PUBLISHERS', 20);
const PAGES_PER_PUBLISHER = intEnv('APPPULSE_ADS_META_PAGES', 1);
const PAGE_SIZE = 50;
const GAP_MS = intEnv('APPPULSE_ADS_META_GAP_MS', 1500);
const FIELDS = 'id,ad_creation_time,ad_creative_bodies,ad_creative_link_captions,ad_creative_link_descriptions,ad_creative_link_titles,ad_delivery_start_time,ad_delivery_stop_time,bylines,languages,page_id,page_name,publisher_platforms,eu_total_reach,impressions,target_locations';

const first = a => (Array.isArray(a) ? a.find(x => typeof x === 'string' && x.trim()) ?? '' : '');

/** One ads_archive page -> { items, next }. `now` is the day an ad without a stop time counts as still running. */
export function parse(json, now = new Date().toISOString().slice(0, 10)) {
  if (!Array.isArray(json?.data)) throw new Error(`Meta Ad Library: thiếu data${json?.error?.message ? ` (${json.error.message})` : ''} (API đổi định dạng?)`);
  const items = json.data.map(a => {
    if (!a?.id) throw new Error('Meta Ad Library: mẫu thiếu id (API đổi định dạng?)');
    const start = dayOf(a.ad_delivery_start_time) ?? dayOf(a.ad_creation_time);
    const stop = dayOf(a.ad_delivery_stop_time);
    const reach = Number(a.eu_total_reach);
    const imp = a.impressions && Number(a.impressions.lower_bound);
    const body = first(a.ad_creative_bodies);
    const title = first(a.ad_creative_link_titles);
    return {
      id: `meta-ads:${a.id}`, source: 'meta-ads', type: 'unknown',
      advertiser: a.page_name ?? '', advertiser_id: a.page_id ? String(a.page_id) : '', game: '',
      text: [title, body].filter(Boolean).join('\n'), thumb_url: '', preview_url: '', landing_url: '',
      page_url: `https://www.facebook.com/ads/library/?id=${a.id}`,
      media: (a.publisher_platforms ?? []).map(String), regions: (a.target_locations ?? []).map(l => l?.name).filter(Boolean).slice(0, 30),
      first_seen: start, last_seen: stop ?? now, days_running: daysBetween(start, stop ?? now),
      impressions: Number.isFinite(reach) && reach > 0 ? reach : Number.isFinite(imp) ? imp : null,
      impressions_label: reach > 0 ? `${reach.toLocaleString('en-US')} người tiếp cận (EU)` : a.impressions ? `${a.impressions.lower_bound ?? '?'}–${a.impressions.upper_bound ?? '?'} lượt hiển thị` : '',
      impressions_kind: reach > 0 ? 'exact' : a.impressions ? 'band' : '',
      extra: { bylines: a.bylines ?? '', languages: a.languages ?? [], active: !stop },
    };
  });
  return { items, next: json.paging?.cursors?.after && json.paging?.next ? json.paging.cursors.after : null };
}

export default {
  id: 'meta-ads',
  label: 'Meta Ad Library (API)',
  order: 20,
  needsKey: ['META_AD_LIBRARY_TOKEN'],
  timeoutMs: 280000,
  async fetch({ db }) {
    if (!hasEnv('META_AD_LIBRARY_TOKEN')) return disabledResult('Meta Ad Library (API)', this.needsKey);
    const token = process.env.META_AD_LIBRARY_TOKEN.trim();
    const state = getState(db, 'meta-ads');
    const now = new Date().toISOString();
    const todo = publishers(db)
      .sort((a, b) => (state[a.key]?.t ?? '') < (state[b.key]?.t ?? '') ? -1 : (state[a.key]?.t ?? '') > (state[b.key]?.t ?? '') ? 1 : b.games - a.games)
      .slice(0, PUBLISHERS_PER_SYNC);
    const items = [], covered = [], report = [];
    let failed = 0, lastError = '';
    for (const pub of todo) {
      try {
        const got = [];
        let after = null;
        for (let page = 0; page < PAGES_PER_PUBLISHER; page++) {
          const q = new URLSearchParams({
            search_terms: pub.name, ad_type: 'ALL', ad_active_status: 'ALL', ad_reached_countries: JSON.stringify(COUNTRIES),
            fields: FIELDS, limit: String(PAGE_SIZE), access_token: token, ...(after ? { after } : {}),
          });
          const out = parse(await getJson(`https://graph.facebook.com/${VERSION}/ads_archive?${q}`));
          await sleep(GAP_MS);
          // search_terms also matches ad text: keep only pages whose name is the publisher's
          got.push(...out.items.filter(it => { const k = nameKey(it.advertiser); return k === pub.key || (k + ' ').startsWith(`${pub.key} `); }));
          after = out.next;
          if (!after || !out.items.length) break;
        }
        for (const it of got) it.extra.publisher = pub.name;
        items.push(...got);
        covered.push(...new Set(got.map(g => g.advertiser_id)));
        state[pub.key] = { t: now, name: pub.name, n: got.length };
      } catch (err) {
        failed++; lastError = err.message;
        report.push({ source: `Meta Ads · ${pub.name}`, count: 0, error: err.message });
        if (err.status === 429 || err.status === 401 || err.status === 403) break; // bad / throttled token: stop, keep rows
      }
    }
    if (!items.length && failed) throw new Error(lastError);
    report.unshift({ source: 'Meta Ad Library (API)', count: items.length, error: null });
    return { items, covered, state: { key: 'meta-ads', value: state }, report };
  },
};
