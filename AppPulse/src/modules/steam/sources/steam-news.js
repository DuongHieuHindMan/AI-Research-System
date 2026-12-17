// Steam "last update" date per app (Valve, no key): ISteamNews/GetNewsForApp/v2?appid=<id>&feeds=steam_community_announcements.
// The newest announcement that looks like a patch/update is the game's last update (post date, title, link). Steam has no
// official "last updated" field; this is the developers' own post, so a game that patches without posting shows an older date.
// Candidates: HOT apps (on a steam_lists list, or ccu > 0). Never checked first, then the stalest check (>= 3 days old), ccu desc;
// at most APPPULSE_STEAM_NEWS_PER_SYNC (3000) per sync on APPPULSE_STEAM_NEWS_CONCURRENCY (8) workers inside APPPULSE_STEAM_NEWS_BUDGET_S (600 s).
// `news_at` records the check even when no update post exists, so such an app is not asked again for 3 days.
import { getJson, knob, sleep } from '../util.js';

const URL = id => `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=10&maxlength=1&feeds=steam_community_announcements`;
const PER_SYNC = knob('APPPULSE_STEAM_NEWS_PER_SYNC', 3000);
const CONCURRENCY = knob('APPPULSE_STEAM_NEWS_CONCURRENCY', 8);
const BUDGET_S = knob('APPPULSE_STEAM_NEWS_BUDGET_S', 600);
const RECHECK_DAYS = 3;
const LOOKS_LIKE_UPDATE = /update|patch|hotfix|version|\bv\d|changelog|release notes?|bản cập nhật/i;

/** Hot apps to ask, never-checked first, then the stalest; apps checked within `recheckDays` are skipped. */
export function candidates(db, now = Date.now(), recheckDays = RECHECK_DAYS) {
  const cutoff = new Date(now - recheckDays * 864e5).toISOString();
  return db.prepare(`SELECT id FROM steam_games WHERE (id IN (SELECT id FROM steam_lists) OR ccu > 0) AND (news_at IS NULL OR news_at < ?)
    ORDER BY news_at IS NOT NULL, news_at, ccu DESC, CAST(id AS INTEGER)`).all(cutoff).map(r => r.id);
}

/** API body -> { last_update: 'YYYY-MM-DD', last_update_title, last_update_url } of the newest update-like post, or null. Throws when the shape changed. */
export function parse(body, id) {
  if (body && typeof body === 'object' && !Object.keys(body).length) return null; // Valve answers {} for an app with no news
  const items = body?.appnews?.newsitems;
  if (!Array.isArray(items)) throw new Error(`Steam News ${id}: câu trả lời đổi cấu trúc (thiếu appnews.newsitems)`);
  const post = items.filter(n => Number.isInteger(n?.date) && n.title && (n.tags?.includes('patchnotes') || LOOKS_LIKE_UPDATE.test(n.title))).sort((a, b) => b.date - a.date)[0];
  return post ? { last_update: new Date(post.date * 1000).toISOString().slice(0, 10), last_update_title: post.title, last_update_url: `https://store.steampowered.com/news/app/${id}/view/${post.gid}` } : null;
}

export default {
  id: 'steam-news', label: 'Steam News (ngày update gần nhất)', order: 16, bulk: true,
  timeoutMs: (Number.isFinite(BUDGET_S) ? BUDGET_S : 3600) * 1000 + 120000,
  async fetch({ db }) {
    const ids = candidates(db).slice(0, PER_SYNC), now = new Date().toISOString(), deadline = Date.now() + BUDGET_S * 1000;
    const items = [];
    let next = 0, failed = 0, found = 0, limit = CONCURRENCY;
    const worker = async w => {
      while (next < ids.length && Date.now() < deadline) {
        while (w >= limit && next < ids.length && Date.now() < deadline) await sleep(200); // a worker above the (lowered) limit idles until the list ends
        if (next >= ids.length || Date.now() >= deadline) break;
        const id = ids[next++];
        try {
          const u = parse(await getJson(URL(id), { tries: 3, retryWait: 3000, ms: 15000 }), id);
          items.push({ id, news_at: now, ...u }); if (u) found++;
        } catch (e) {
          if (e.status === 429) limit = Math.max(1, limit >> 1);
          else if (/đổi cấu trúc/.test(e.message)) throw e;
          failed++;
        }
      }
    };
    const t0 = Date.now();
    await Promise.all(Array.from({ length: CONCURRENCY }, (_, w) => worker(w)));
    if (next && failed > next / 2) throw new Error(`Steam News: ${failed}/${next} app không đọc được (API đổi hoặc bị chặn?)`);
    return { items, metrics: [], note: `hỏi ${next}/${ids.length} app hot cần kiểm tra, ${found} có bài update, lỗi ${failed}, ${Math.round((Date.now() - t0) / 1000)}s, luồng ${limit}` };
  },
};
