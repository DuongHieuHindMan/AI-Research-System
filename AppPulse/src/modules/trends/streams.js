// Streamer & Review radar: storage (stream_stats, review_videos), Buzz score and the list/detail queries behind /api/trends/streams.
// One row per (day, source, game): viewers / hours / channels / top streamers from the stream sources, mentions / channels / views from the YouTube review source.
import { db } from '../../db.js';
import { termKey } from './util.js';

export const FORMULA = 'Buzz = 10 × [ log₁₀(1 + người xem Twitch~ + Kick) × (1 + tăng trưởng, tối đa +300%) + ½·log₁₀(1 + kênh đang stream) + log₁₀(1 + số kênh review 7 ngày) × log₁₀(1 + lượt xem review 7 ngày) ]. Douyu (độ nóng, không phải người xem) và Facebook Gaming / TikTok LIVE (không có dữ liệu công khai) không tính vào điểm.';
const PAGE = 50;
const RETENTION_DAYS = 90;
const REVIEW_SRC = 'youtube-reviews';
const VIEWER_SRC = ['twitchtracker', 'kick'];
// Twitch/Kick categories that are not games
const NON_GAME = new Set(['just chatting', 'irl', 'music', 'sports', 'art', 'asmr', 'just sleeping', 'slots', 'slots casino', 'talk shows podcasts', 'special events', 'pools hot tubs and beaches', 'travel outdoors', 'food drink', 'gambling', 'politics', 'chess', 'poker', 'live', 'science technology', 'software and game development', 'makers crafting', 'fitness health', 'animals aquariums and zoos', 'creative', 'virtual casino', 'sports betting', 'watch parties', 'the game awards', 'gamescom', 'summer game fest', 'esports', 'tabletop rpgs', 'dungeons dragons']);
// the same game under the names Twitch / Kick / video titles use
const ALIAS = { 'grand theft auto vi': 'gta 6', 'grand theft auto 6': 'gta 6', 'grand theft auto v': 'gta v', 'grand theft auto 5': 'gta v' };
export const gameKey = name => { const k = termKey(String(name).replace(/\s*\([^)]*\)\s*$/, '')); return ALIAS[k] ?? k; };

export const buzzOf = ({ viewers = 0, growth = 0, channels = 0, reviewChannels = 0, reviewViews = 0 }) => {
  const g = Math.min(Math.max(growth ?? 0, 0), 3);
  return +(10 * (Math.log10(1 + viewers) * (1 + g) + 0.5 * Math.log10(1 + channels) + Math.log10(1 + reviewChannels) * Math.log10(1 + reviewViews))).toFixed(1);
};

const cache = new Map();
export const clearStreamCache = () => cache.clear();
const memo = (k, fn) => { const h = cache.get(k); if (h && Date.now() - h.at < 30000) return h.v; const v = fn(); cache.set(k, { at: Date.now(), v }); return v; };

/** Writes today's rows of every stream source that answered (a failed/empty source keeps its older days). */
export function saveStreams(results, day, nowIso) {
  const ins = db.prepare(`INSERT OR IGNORE INTO stream_stats (day, source, game_key, game, viewers, hours, channels, mentions, views, extra, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const per = {};
  db.exec('BEGIN');
  try {
    for (const r of results) {
      if (r.source.kind !== 'stream' || r.error || !r.items.length) continue;
      db.prepare('DELETE FROM stream_stats WHERE source = ? AND day = ?').run(r.source.id, day);
      let n = 0;
      if (r.source.id === REVIEW_SRC) {
        const since = Date.now() - 7 * 86400e3, by = new Map();
        db.exec('DELETE FROM review_videos');
        const iv = db.prepare('INSERT OR REPLACE INTO review_videos (video_id, game_key, title, channel, channel_id, url, published, views, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        for (const v of r.items) {
          iv.run(v.id, gameKey(v.game_key), v.title, v.channel, v.channel_id, v.url, v.published, v.views, nowIso);
          if (Date.parse(v.published) < since) continue;
          const k = gameKey(v.game_key), g = by.get(k) ?? { mentions: 0, ch: new Set(), views: 0 };
          g.mentions++; g.ch.add(v.channel_id); g.views += v.views;
          by.set(k, g);
        }
        for (const [key, g] of by) n += ins.run(day, REVIEW_SRC, key, key, null, null, g.ch.size, g.mentions, g.views, '{}', nowIso).changes;
      } else {
        for (const it of [...r.items].sort((a, b) => (b.viewers ?? 0) - (a.viewers ?? 0))) {
          const key = gameKey(it.game);
          if (!key) continue;
          n += ins.run(day, r.source.id, key, it.game, it.viewers ?? null, it.hours ?? null, it.channels ?? null, null, null, JSON.stringify(it.extra ?? {}), nowIso).changes;
        }
      }
      per[r.source.id] = n;
    }
    db.prepare('DELETE FROM stream_stats WHERE day < ?').run(new Date(Date.now() - RETENTION_DAYS * 86400e3).toISOString().slice(0, 10));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  clearStreamCache();
  return per;
}

const rows = (sql, ...args) => { const st = db.prepare(sql); st.setReturnArrays(true); return st.all(...args); };
const parse = s => { try { return JSON.parse(s); } catch { return {}; } };

function collect() {
  return memo('all', () => {
    const latest = Object.fromEntries(db.prepare('SELECT source, MAX(day) AS d FROM stream_stats GROUP BY source').all().map(r => [r.source, r.d]));
    const games = new Map();
    const get = (key, name) => { let g = games.get(key); if (!g) games.set(key, g = { key, game: name, src: {}, series: new Map(), review: null }); return g; };
    for (const [source, day, key, game, viewers, hours, channels, mentions, views, extra] of rows('SELECT source, day, game_key, game, viewers, hours, channels, mentions, views, extra FROM stream_stats ORDER BY day')) {
      const g = get(key, game);
      if (day === latest[source]) {
        if (source === REVIEW_SRC) g.review = { mentions, channels, views, day };
        else g.src[source] = { viewers, hours, channels, day, ...parse(extra) };
      }
      if (VIEWER_SRC.includes(source) && viewers) g.series.set(day, (g.series.get(day) ?? 0) + viewers);
      if (source !== REVIEW_SRC) g.game = game; // review rows only know the key: prefer a streamed name
    }
    const today = VIEWER_SRC.map(s => latest[s] ?? '').sort().at(-1);
    const days = new Set([...games.values()].flatMap(g => [...g.series.keys()]));
    const out = [];
    for (const g of games.values()) {
      if (NON_GAME.has(g.key)) continue;
      const cur = VIEWER_SRC.reduce((n, s) => n + (g.src[s]?.viewers ?? 0), 0);
      const prev = [...g.series].filter(([d]) => d < today).map(([, v]) => v);
      const growth = days.size >= 2 && prev.length && cur ? cur / (prev.reduce((a, b) => a + b, 0) / prev.length) - 1 : null;
      const chan = g.src.twitchtracker?.channels ?? null; // shown as is; the score falls back to the number of streamers listed
      const streamers = VIEWER_SRC.flatMap(s => (g.src[s]?.streamers ?? []).map(x => ({ ...x, source: s }))).sort((a, b) => b.viewers - a.viewers);
      const buzz = buzzOf({ viewers: cur, growth, channels: chan ?? streamers.length, reviewChannels: g.review?.channels ?? 0, reviewViews: g.review?.views ?? 0 });
      out.push({ key: g.key, game: g.game, viewers: cur, growth, channels: chan, buzz, src: g.src, review: g.review, streamers, series: [...g.series].map(([day, v]) => ({ day, value: v })) });
    }
    return { out, latest, hasHistory: days.size >= 2 };
  });
}

const SORTS = {
  buzz: (a, b) => b.buzz - a.buzz,
  viewers: (a, b) => b.viewers - a.viewers || (b.src.douyu?.viewers ?? 0) - (a.src.douyu?.viewers ?? 0),
  growth: (a, b) => b.growth - a.growth,
  reviews: (a, b) => (b.review?.mentions ?? 0) - (a.review?.mentions ?? 0) || (b.review?.views ?? 0) - (a.review?.views ?? 0),
};

/** Steam CCU + mobile link for the games of one page (same title, case-insensitive). */
function crossOf(list) {
  const titles = [...new Set(list.map(g => g.game))];
  if (!titles.length) return {};
  const ph = titles.map(() => '?').join(',');
  const out = {};
  try { for (const r of db.prepare(`SELECT id, title, ccu FROM steam_games WHERE title COLLATE NOCASE IN (${ph}) ORDER BY ccu DESC`).all(...titles)) out[termKey(r.title)] ??= { steam: { id: r.id, ccu: r.ccu } }; } catch { /* steam module not synced */ }
  try { for (const r of db.prepare(`SELECT store, id, title FROM apps WHERE kind = 'game' AND title COLLATE NOCASE IN (${ph}) ORDER BY ratings DESC`).all(...titles)) (out[termKey(r.title)] ??= {}).mobile ??= { store: r.store, id: r.id }; } catch { /* mobile module not synced */ }
  return out;
}

export function listStreams(params) {
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'buzz';
  const q = termKey(params.get('q') || '');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { out, latest, hasHistory } = collect();
  let list = out.filter(g => (!q || g.key.includes(q)) && (g.viewers || g.src.douyu || g.review));
  if (sort === 'viewers') list = list.filter(g => g.viewers || g.src.douyu);
  if (sort === 'growth') list = list.filter(g => g.growth != null && g.viewers >= 500);
  if (sort === 'reviews') list = list.filter(g => g.review?.mentions);
  list = [...list].sort((a, b) => SORTS[sort](a, b) || b.buzz - a.buzz);
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  const cross = crossOf(slice);
  return {
    sort, page, pageSize: PAGE, total: list.length, formula: FORMULA, latest, hasHistory,
    counts: { buzz: out.length, viewers: out.filter(g => g.viewers || g.src.douyu).length, growth: out.filter(g => g.growth != null && g.viewers >= 500).length, reviews: out.filter(g => g.review?.mentions).length },
    rows: slice.map(g => ({ ...g, streamers: g.streamers.slice(0, 3), ...(cross[g.key] ?? {}) })),
  };
}

export function streamDetail(params) {
  const key = gameKey(params.get('key') || '');
  const g = collect().out.find(x => x.key === key);
  if (!g) return { key, found: false };
  const videos = db.prepare('SELECT title, channel, url, published, views FROM review_videos WHERE game_key = ? ORDER BY published DESC LIMIT 30').all(key).map(v => ({ ...v }));
  const douyu = g.src.douyu?.streamers ?? [];
  return { found: true, ...g, douyuStreamers: douyu, videos, ...(crossOf([g])[key] ?? {}) };
}
