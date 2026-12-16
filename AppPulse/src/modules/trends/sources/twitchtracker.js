// TwitchTracker game rankings (keyless HTML; robots.txt only disallows /api, /u, /search, /*/fragments): viewers (live, else 7-day average), hours watched and
// average channels per Twitch game, then the top live streamers of the biggest games. Numbers are third-party estimates of Twitch.
import { decodeHtml, sleep, UA } from '../util.js';

const BASE = 'https://twitchtracker.com';
const GAP_MS = Number(process.env.APPPULSE_TRENDS_TT_GAP_MS) || 2500;     // Cloudflare answered 429 after ~10 requests at 1.1 s; 2.5 s ≈ 24/min
const RETRY_MS = 65000; // the 429 block lasts about a minute
const AVG_PAGES = Number(process.env.APPPULSE_TRENDS_TT_MAX_PAGES) || 20;  // /games: top 400 games by 7-day average viewers
const LIST_PAGES = 3;                                                       // live / hours / channels lists: top 60 games
const GAME_PAGES = Number(process.env.APPPULSE_TRENDS_TT_GAMES) || 15;     // top live streamers for this many games
// shortcut: TwitchTracker meters ~70 requests per window (x-ratelimit-limit) and answers 429 for a minute after; the plan below stays under it
const BUDGET_MS = Number(process.env.APPPULSE_TRENDS_TT_BUDGET_S || 330) * 1000;

/** One ranking page -> [{ rank, id, name, value, change }]; [] past the last page; throws when the page is not a ranking at all. */
export function parseList(html) {
  if (!html.includes('ranked-list')) throw new Error('twitchtracker: không thấy bảng xếp hạng (site đổi định dạng hoặc Cloudflare chặn)');
  return [...html.matchAll(/<div class="ranked-item">([\s\S]*?)<div class="ri-share/g)].map(([, b]) => {
    const rank = Number(b.match(/ri-position[^>]*>#(\d+)/)?.[1]);
    const link = b.match(/<a href="\/games\/(\d+)">([^<]*)<\/a>/);
    const value = b.match(/class="to-number-lg">([\d.]+)</)?.[1];
    if (!rank || !link || value == null) throw new Error('twitchtracker: dòng xếp hạng thiếu trường (site đổi định dạng?)');
    const change = Number(b.match(/ri-change[\s\S]*?to-number-lg">([\d.]+)</)?.[1] ?? 0) * (/text-danger/.test(b) ? -1 : 1);
    return { rank, id: link[1], name: decodeHtml(link[2]), value: Number(value), change };
  });
}

/** Game page -> top live streams [{ name, url, viewers }] (empty when the game has none live). */
export function parseGame(html) {
  const sec = html.match(/Top Live [^<]*Streams<\/h4>([\s\S]*?)<\/table>/);
  if (!sec) throw new Error('twitchtracker: thiếu bảng "Top Live Streams" (site đổi định dạng?)');
  return [...sec[1].matchAll(/<a href="\/([\w]+)">([^<]*)<\/a>[\s\S]*?class="to-number">(\d+)</g)]
    .map(([, login, name, v]) => ({ name: decodeHtml(name), url: `https://www.twitch.tv/${login}`, viewers: Number(v) }));
}

/** GET with the rate-limit header read; stops asking when the window is nearly used up. */
async function get(url, stat, notes) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const left = Number(r.headers.get('x-ratelimit-remaining'));
  if (r.headers.has('x-ratelimit-remaining') && left <= 2 && !stat.blocked) { stat.blocked = true; notes.push(`x-ratelimit-remaining=${left}: dừng sớm để không bị 429`); }
  return r.text();
}

async function crawl(path, maxPages, notes, deadline, stat) {
  const rows = [];
  for (let page = 1; page <= maxPages && Date.now() < deadline; page++) {
    let list;
    for (let attempt = 0; ; attempt++) {
      stat.requests++;
      try { list = parseList(await get(`${BASE}${path}${page > 1 ? `?page=${page}` : ''}`, stat, notes)); break; } catch (err) {
        if (attempt === 0 && /HTTP 429/.test(err.message)) { await sleep(RETRY_MS); continue; } // one patient retry, then give up
        if (/HTTP (429|403)/.test(err.message)) stat.blocked = true; // rate limited / challenged: stop asking for anything else
        if (page === 1) throw err;
        notes.push(`${path} trang ${page}: ${err.message}`); // keep the pages already read
        list = null;
        break;
      }
    }
    if (!list) break;
    if (stat.blocked) { rows.push(...list); break; }
    if (!list.length || list[0].rank <= (rows.at(-1)?.rank ?? 0)) break;
    rows.push(...list);
    await sleep(GAP_MS);
  }
  return rows;
}

export default {
  id: 'twitchtracker',
  label: 'TwitchTracker (Twitch)',
  kind: 'stream',
  streamKind: 'estimate',
  order: 70,
  timeoutMs: BUDGET_MS + 60000,
  async fetch() {
    const t0 = Date.now(), deadline = t0 + BUDGET_MS, notes = [];
    const stat = { requests: 0, blocked: false };
    // /games (average viewers of 7 days) is the list that always answers; /games/live (viewers right now) and the others are best effort: Cloudflare answers 429 to them first
    const avg = await crawl('/games', AVG_PAGES, notes, deadline, stat);
    if (!avg.length) throw new Error('twitchtracker: bảng /games rỗng');
    const optional = async (path, max) => {
      if (stat.blocked) return [];
      try { return await crawl(path, max, notes, deadline, stat); } catch (err) { notes.push(`${path}: ${err.message}`); return []; }
    };
    const live = await optional('/games/live', LIST_PAGES);
    const hours = await optional('/games/time-watched', LIST_PAGES);
    const chans = await optional('/games/average-channels', LIST_PAGES);
    const games = new Map();
    const row = r => {
      let g = games.get(r.id);
      if (!g) games.set(r.id, g = { id: r.id, game: r.name, viewers: null, hours: null, channels: null, extra: { id: r.id, url: `${BASE}/games/${r.id}`, basis: live.length ? 'live' : 'avg7d' } });
      return g;
    };
    for (const r of avg) { const g = row(r); g.extra.rank = r.rank; g.extra.avg_viewers = r.value; g.extra.change = r.change; if (!live.length) g.viewers = r.value; }
    for (const r of live) row(r).viewers = r.value;
    for (const r of hours) row(r).hours = r.value;
    for (const r of chans) row(r).channels = Math.round(r.value);
    const items = [...games.values()];
    // top live streamers of the biggest games (Just Chatting etc. included: they are real Twitch categories, the matcher decides what is a game later)
    for (const g of items.filter(i => i.viewers).sort((a, b) => b.viewers - a.viewers).slice(0, GAME_PAGES)) {
      if (stat.blocked || Date.now() > deadline) { notes.push(stat.blocked ? 'TwitchTracker 429: bỏ qua streamer của các game còn lại' : 'hết ngân sách thời gian: bỏ qua streamer của các game còn lại'); break; }
      try { stat.requests++; g.extra.streamers = parseGame(await get(`${BASE}/games/${g.id}`, stat, notes)).slice(0, 8); } catch (err) { notes.push(`game ${g.id}: ${err.message}`); }
      await sleep(GAP_MS);
    }
    return { items, report: [{ source: 'TwitchTracker', count: items.length, error: null, requests: stat.requests, ms: Date.now() - t0, ...(notes.length ? { note: notes.join('; ') } : {}) }] };
  },
};
