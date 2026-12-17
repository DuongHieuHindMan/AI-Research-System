// Steam's own store API (IStoreBrowseService, no key): names, developers, release date, review summary and tags for a batch of
// appids, 100 per request. Shared by steam-charts (the charts list ids only) and steam-details (the incremental backfill).
import { getJson, toneOf } from './util.js';

const BROWSE = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1';
const TAGS = 'https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english';
export const BATCH = 100; // 400 ids overflow the URL (HTTP 400)

/** tagid -> name; throws when the list is not the shape this reader knows. */
export async function fetchTagNames() {
  const tags = (await getJson(TAGS))?.response?.tags;
  if (!Array.isArray(tags) || !tags.length || !tags[0].name) throw new Error('Steam GetTagList: câu trả lời đổi cấu trúc');
  return new Map(tags.map(t => [t.tagid, t.name]));
}

/** One GetItems answer -> { items, missing }: `missing` = ids the store no longer lists (delisted / not public). */
export function parseBrowse(json, tagNames = new Map(), now = new Date().toISOString()) {
  const list = json?.response?.store_items;
  if (!Array.isArray(list)) throw new Error('Steam GetItems: thiếu response.store_items (cấu trúc đổi?)');
  const items = [], missing = [];
  for (const it of list) {
    const id = String(it.appid ?? it.id ?? '');
    if (!id) continue;
    if (it.success !== 1 || !it.name) { missing.push(id); continue; }
    const rv = it.reviews?.summary_filtered;
    const released = it.release?.steam_release_date > 0 ? new Date(it.release.steam_release_date * 1000).toISOString().slice(0, 10) : null;
    const tags = [...(it.tags ?? [])].sort((a, b) => b.weight - a.weight).map(t => tagNames.get(t.tagid)).filter(Boolean).slice(0, 8);
    items.push({
      id, title: it.name, developer: it.basic_info?.developers?.[0]?.name ?? null, publisher: it.basic_info?.publishers?.[0]?.name ?? null,
      released, tags, details_at: now,
      ...(rv?.review_count
        ? { review_count: rv.review_count, review_summary: rv.review_score_label, review_tone: toneOf(rv.review_score_label), pct_positive: rv.percent_positive }
        : { review_count: 0, review_summary: 'No Reviews', review_tone: 'mixed' }),
    });
  }
  return { items, missing };
}

/** Details of many appids: batches of BATCH, in order. A failed batch rejects (callers decide what a partial result is worth). */
export async function fetchBrowse(ids, tagNames, { onBatch } = {}) {
  const items = [], missing = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const input = { ids: ids.slice(i, i + BATCH).map(appid => ({ appid: Number(appid) })), context: { language: 'english', country_code: 'US' }, data_request: { include_basic_info: true, include_release: true, include_reviews: true, include_tag_count: 8 } };
    const out = parseBrowse(await getJson(`${BROWSE}?input_json=${encodeURIComponent(JSON.stringify(input))}`), tagNames);
    items.push(...out.items); missing.push(...out.missing);
    onBatch?.();
  }
  return { items, missing };
}
