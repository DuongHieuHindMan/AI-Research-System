// Gravity Engine rankings (primary chart source). Items are flat chart rows: one per game per list.
import { GRAVITY_PAGES, chartHeaders } from '../util.js';

function extractInitialState(html) {
  const m = html.match(/<script[^>]*id="rank-initial-state"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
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
      const info = item?.app_info;
      const name = String(info?.app_name || '').trim();
      if (!name) continue;
      const genreParts = [info.game_type_main_name, info.game_type_sub_name]
        .map(s => String(s ?? '').trim())
        .filter(s => s && !/^\d+$/.test(s));
      const firstMsg = String(item.change_label?.first_msg || '');
      items.push({
        src: 'gravity',
        platform: src.platform,
        list,
        id: String(info.mini_app_id || info.app_id || `${src.platform}_${item.ranking}`).trim(),
        name,
        publisher: info.publisher_name || null,
        genre: genreParts.length ? genreParts.join(' · ') : null,
        description: info.description || info.subtitle || null,
        icon: info.icon_url || '',
        rank: Number(item.ranking),
        change: typeof item.change === 'number' ? item.change : null,
        fresh: firstMsg.includes('新上榜') || firstMsg.includes('新进'),
      });
    }
  }
  return { items, report };
}

export default {
  id: 'gravity',
  label: 'Gravity Engine',
  order: 10,
  // A failing page (WeChat or Douyin) is reported per list; the source itself fails only when every page fails.
  async fetch() {
    const pages = await Promise.all(GRAVITY_PAGES.map(src => fetchPage(src).catch(err => ({
      items: [],
      report: Object.values(src.listMap).map(list => ({ platform: src.platform, list, rows: 0, error: err.message })),
    }))));
    const report = pages.flatMap(p => p.report);
    if (report.every(r => r.error)) throw new Error(report[0].error);
    return { items: pages.flatMap(p => p.items), metrics: [], report };
  },
};
