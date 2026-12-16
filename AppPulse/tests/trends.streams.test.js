// Streamer & Review radar: every parser on a trimmed recorded answer (changed shape throws), title matcher, Buzz score, save()/list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-streams-'));
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { default: trends } = await import('../src/modules/trends/index.js');
const fx = f => fs.readFileSync(new URL(`./fixtures/trends/${f}`, import.meta.url), 'utf8');
migrateCore(db);
trends.migrate(db);

test('twitchtracker: ranking rows, top live streamers, changed shape throws', async () => {
  const { parseList, parseGame } = await import('../src/modules/trends/sources/twitchtracker.js');
  const live = parseList(fx('twitchtracker-live.html'));
  assert.equal(live.length, 4);
  assert.deepEqual([live[0].rank, live[0].name, live[0].id], [1, 'Just Chatting', '509658']);
  assert.ok(live.every(r => r.value > 0 && /^\d+$/.test(r.id)));
  assert.ok(parseList(fx('twitchtracker-hours.html'))[0].value > 1e5, 'hours watched');
  assert.deepEqual(parseList(fx('twitchtracker-avg.html')).map(r => r.rank), [1, 2, 3, 4], '/games = 7-day average viewers');
  assert.equal(parseList('<html><div class="ranked-list"></div></html>').length, 0, 'past the last page = empty, not an error');
  const s = parseGame(fx('twitchtracker-game.html'));
  assert.ok(s.length >= 3 && s[0].viewers >= s[1].viewers && s[0].url.startsWith('https://www.twitch.tv/'));
  assert.throws(() => parseList('<html>Just a moment...</html>'), /twitchtracker/);
  assert.throws(() => parseGame('<html></html>'), /Top Live/);
});

test('kick: Games subcategories with viewers, livestreams, changed shape throws', async () => {
  const { parseSubcategories, parseStreams } = await import('../src/modules/trends/sources/kick.js');
  const { rows } = parseSubcategories(JSON.parse(fx('kick-subcategories.json')));
  assert.ok(rows.length >= 5 && rows.every(r => r.slug && r.viewers >= 0));
  assert.ok(rows.some(r => r.top === 'Games') && rows.some(r => r.top !== 'Games'));
  const st = parseStreams(JSON.parse(fx('kick-livestreams.json')));
  assert.ok(st.length >= 1 && st[0].url.startsWith('https://kick.com/') && typeof st[0].viewers === 'number');
  assert.throws(() => parseSubcategories({ data: [{ name: 'x' }], last_page: 1 }), /kick/);
  assert.throws(() => parseStreams({}), /kick/);
});

test('douyu: game rooms only, heat summed per game, alias to the international name', async () => {
  const { parseRooms, aggregate } = await import('../src/modules/trends/sources/douyu.js');
  const rooms = parseRooms(JSON.parse(fx('douyu-rooms.json')));
  assert.ok(rooms.length > 10 && rooms.every(r => [1, 9, 15].includes(r.cid) && r.game !== '热门游戏'));
  assert.ok(!rooms.some(r => r.game === '星秀' || r.game === '户外'), 'entertainment categories are not games');
  const items = aggregate(rooms);
  const cs = items.find(i => i.game === 'Counter-Strike 2');
  assert.ok(cs && cs.channels >= 1 && cs.viewers === rooms.filter(r => r.game === 'CS2').reduce((n, r) => n + r.heat, 0) && cs.extra.streamers[0].url.startsWith('https://www.douyu.com/'));
  assert.deepEqual(items.map(i => i.viewers), items.map(i => i.viewers).sort((a, b) => b - a));
  assert.throws(() => parseRooms({ error: 0, data: {} }), /douyu/);
  assert.equal(parseRooms({ error: 0, data: { rl: [{ type: 1, rid: 1, ol: 5, c2name: 'CS2', cid1: 1 }, { type: 1, rid: 2 }] } }).length, 1, 'an ad row without a category is skipped');
  assert.throws(() => parseRooms({ error: 0, data: { rl: [{ type: 1, rid: 2 }] } }), /douyu/, 'but a page of only such rows is a shape change');
});

test('youtube channel feed: videos with views from media:statistics', async () => {
  const { parseFeed } = await import('../src/modules/trends/sources/youtube-reviews.js');
  const v = parseFeed(fx('youtube-channel-feed.xml'));
  assert.equal(v.length, 4);
  assert.ok(v[0].id && v[0].channel === 'IGN' && v[0].url.includes(v[0].id) && v.every(x => Number.isInteger(x.views)));
  assert.ok(v.some(x => x.views > 0));
  assert.throws(() => parseFeed('<html>consent</html>'), /Atom/);
});

test('title matcher: longest catalog match; 1-2 word names must be popular, generic words never match alone', async () => {
  const { matchGame } = await import('../src/modules/trends/match.js');
  const keys = new Set(['elden ring', 'elden ring nightreign', 'hades', 'hades ii', 'palworld', 'control', 'it takes two', 'dead cells', 'valley', 'the dark pictures man of medan', 'nicole', 'cam', 'the']);
  const pop = new Set(['elden ring', 'hades', 'hades ii', 'palworld', 'dead cells', 'cam']);
  const m = t => matchGame(t, keys, c => pop.has(c))?.key ?? null;
  assert.equal(m('Elden Ring Nightreign Review - A new co-op roguelite'), 'elden ring nightreign', 'longest match wins');
  assert.equal(m('I finally finished Elden Ring!'), 'elden ring');
  assert.equal(m('Palworld is back'), 'palworld', '>= 6 letters single word');
  assert.equal(m('Hades Review | worth it?'), 'hades', 'short word + marker');
  assert.equal(m('Hades is great'), null, 'short word, no marker');
  assert.equal(m('Hades II review'), 'hades ii');
  assert.equal(m('Little Sheep Valley Release Date Trailer'), null, 'valley is in the catalog but not popular');
  assert.equal(m('GTA 6 Walkthrough Part 21 - NICOLE PARK'), null);
  assert.equal(m('The Dark Pictures Man of Medan walkthrough'), 'the dark pictures man of medan', '3+ words match on the catalog alone');
  assert.equal(m('The Dark Knight trailer'), null, 'generic words never match alone');
  assert.equal(m('Control the narrative'), null, 'stoplisted single word');
  assert.equal(m('Dead Cells gameplay'), 'dead cells');
  assert.equal(m('[GAME CẤM] Đừng Xây Hồ Bơi'), null, 'a span with Vietnamese tone marks is not an English name');
  assert.equal(m('[GAME CAM] Dung Xay Ho Boi'), 'cam', '...but the same letters without marks are');
});

test('buzz: log-scaled, growth capped, reviews add', async () => {
  const { buzzOf } = await import('../src/modules/trends/streams.js');
  assert.equal(buzzOf({}), 0);
  const base = buzzOf({ viewers: 10000, channels: 100 });
  assert.ok(buzzOf({ viewers: 100000, channels: 100 }) > base);
  assert.ok(buzzOf({ viewers: 10000, channels: 100, growth: 1 }) > base);
  assert.equal(buzzOf({ viewers: 10000, channels: 100, growth: 50 }), buzzOf({ viewers: 10000, channels: 100, growth: 3 }));
  assert.ok(buzzOf({ viewers: 10000, channels: 100, reviewChannels: 5, reviewViews: 1e6 }) > base + 20);
  assert.equal(buzzOf({ viewers: 10000, channels: 100, growth: -0.5 }), base, 'a drop is not negative buzz');
});

test('channels.json: unique verified ids, known groups, enough per group', async () => {
  const { GROUPS, listChannels, resolveChannel } = await import('../src/modules/trends/channels.js');
  const l = listChannels();
  assert.ok(l.length >= 100);
  assert.equal(new Set(l.map(c => c.id)).size, l.length);
  assert.ok(l.every(c => /^UC[\w-]{22}$/.test(c.id) && c.name && GROUPS[c.group] && c.verified_at));
  for (const g of ['review', 'indie', 'mobile', 'streamer', 'vn']) assert.ok(l.filter(c => c.group === g).length >= 8, g);
  await assert.rejects(resolveChannel('not a handle!'), /không hợp lệ/);
});

const res = (id, items, error = null, kind = 'stream') => ({ source: { id, label: id, kind }, items, metrics: [], raw: error ? null : { items, report: [{ source: id, count: items.length, error: null }] }, error });
const day = new Date().toLocaleDateString('en-CA');
const tt = [{ game: 'Palworld', viewers: 20000, hours: 1e6, channels: 300, extra: { streamers: [{ name: 'A', url: 'https://www.twitch.tv/a', viewers: 9000 }] } }, { game: 'Just Chatting', viewers: 300000, extra: {} }];
const vid = (id, ch, views, ago = 1) => ({ id, title: 'Palworld review', channel: `C${ch}`, channel_id: `UC${ch}`, url: `https://www.youtube.com/watch?v=${id}`, published: new Date(Date.now() - ago * 86400e3).toISOString(), views, game_key: 'palworld' });

test('save(): stream rows + review aggregates, non-games hidden, failed source keeps rows', async () => {
  const { listStreams, streamDetail } = await import('../src/modules/trends/streams.js');
  const out = trends.sync.save([res('twitchtracker', tt), res('kick', [{ game: 'Palworld', viewers: 5000, extra: {} }]), res('youtube-reviews', [vid('a', 1, 1000), vid('b', 2, 5000), vid('c', 1, 10, 10)])]);
  assert.deepEqual([out.terms.twitchtracker, out.terms.kick, out.terms['youtube-reviews']], [2, 1, 1]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trend_terms').get().n, 0, 'stream rows never leak into trend_terms');
  const l = listStreams(new URLSearchParams());
  assert.deepEqual(l.rows.map(r => r.key), ['palworld'], 'Just Chatting is not a game');
  const p = l.rows[0];
  assert.deepEqual([p.viewers, p.review.mentions, p.review.channels, p.review.views], [25000, 2, 2, 6000], 'only videos of the last 7 days count');
  assert.ok(p.buzz > 0 && p.growth === null);
  assert.equal(listStreams(new URLSearchParams('sort=growth')).total, 0, 'no history yet');
  const d = streamDetail(new URLSearchParams('key=Palworld'));
  assert.equal(d.videos.length, 3);
  assert.equal(d.streamers[0].name, 'A');
  // a failed / empty source leaves its rows alone
  trends.sync.save([res('twitchtracker', [], 'boom'), res('kick', []), res('youtube-reviews', [])]);
  assert.equal(listStreams(new URLSearchParams()).rows[0].viewers, 25000);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM review_videos').get().n, 3);
});

test('gameKey: parenthetical dropped, GTA names joined', async () => {
  const { gameKey } = await import('../src/modules/trends/streams.js');
  assert.equal(gameKey('Grand Theft Auto VI (GTA)'), 'gta 6');
  assert.equal(gameKey('GTA 6'), 'gta 6');
  assert.equal(gameKey('Counter-Strike 2'), 'counter strike 2');
});

test('growth against an earlier day', async () => {
  const { listStreams, clearStreamCache } = await import('../src/modules/trends/streams.js');
  const yday = new Date(Date.now() - 86400e3).toLocaleDateString('en-CA');
  db.prepare("INSERT INTO stream_stats (day, source, game_key, game, viewers) VALUES (?, 'twitchtracker', 'palworld', 'Palworld', 5000)").run(yday);
  clearStreamCache();
  const g = listStreams(new URLSearchParams('sort=growth')).rows[0];
  assert.ok(Math.abs(g.growth - (25000 / 5000 - 1)) < 1e-9);
  assert.equal(g.series.length, 2);
});

test('twitchtracker fetch(): /games/live answering 429 falls back to the 7-day average and stops asking', async t => {
  const { default: src } = await import('../src/modules/trends/sources/twitchtracker.js');
  const calls = [];
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
  t.after(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; });
  globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms > 100 ? 0 : ms, ...a); // no 1.1 s politeness sleeps offline
  globalThis.fetch = async url => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    if (u.pathname !== '/games') return new Response('Access restricted.', { status: 429 });
    return new Response(u.searchParams.get('page') ? '<div class="ranked-list"></div>' : fx('twitchtracker-avg.html'), { status: 200 });
  };
  const out = await src.fetch();
  assert.equal(out.items.length, 4);
  assert.equal(out.items[0].extra.basis, 'avg7d');
  assert.equal(out.items[0].viewers, out.items[0].extra.avg_viewers);
  assert.match(out.report[0].note, /429/);
  assert.deepEqual(calls, ['/games', '/games?page=2', '/games/live', '/games/live'], 'one retry after a 429, then nothing more');
});

test('twitchtracker fetch(): a nearly used-up x-ratelimit window stops the crawl before the 429, keeping the page read', async t => {
  const { default: src } = await import('../src/modules/trends/sources/twitchtracker.js');
  const calls = [];
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
  t.after(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; });
  globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms > 100 ? 0 : ms, ...a);
  globalThis.fetch = async url => { calls.push(new URL(url).pathname); return new Response(fx('twitchtracker-avg.html'), { status: 200, headers: { 'x-ratelimit-remaining': '1' } }); };
  const out = await src.fetch();
  assert.equal(out.items.length, 4);
  assert.match(out.report[0].note, /x-ratelimit-remaining=1/);
  assert.deepEqual(calls, ['/games']);
});
