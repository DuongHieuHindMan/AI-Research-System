// Recorded-shape fixtures, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrateCore } from '../src/core/schema.js';
import { parseBoard, parseChange, parseGamePage, parseNum, parseRange } from '../src/lib/gamedata.js';
import { fromCard, attachIcons, cachedIds, migrateIds, normTitle, universeIds } from '../src/modules/roblox/lib.js';
import details from '../src/modules/roblox/sources/details.js';
import ccucheck, { parse as parseCcucheck } from '../src/modules/roblox/sources/ccucheck.js';
import gamedata, { boardMetrics, earningsMetrics, pageMetrics } from '../src/modules/roblox/sources/gamedata.js';
import { parse as parseRotrends } from '../src/modules/roblox/sources/rotrends.js';
import { parse as parseCreatorExchange } from '../src/modules/roblox/sources/creatorexchange.js';

// Trimmed real responses recorded 2026-12-15.
const fx = f => fs.readFileSync(new URL(`./fixtures/roblox/${f}`, import.meta.url), 'utf8');
const ADOPT = '383310974'; // universe id; its root place is 920587237
const of = (out, id = ADOPT) => Object.fromEntries(out.metrics.filter(m => m.game_id === id).map(m => [m.metric, [m.value, m.kind]]));
const memDb = () => {
  const db = new DatabaseSync(':memory:');
  migrateCore(db);
  migrateIds(db);
  return db;
};
// Replaces fetch with `route(url, init)` -> body (object = JSON, string = text) and records every URL asked.
async function withFetch(route, fn) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    const body = route(String(url), init);
    return body == null ? new Response('nope', { status: 404 }) : new Response(typeof body === 'string' ? body : JSON.stringify(body));
  };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}
const universeApi = url => { const m = url.match(/universes\/v1\/places\/(\d+)\/universe/); return m ? { universeId: m[1] === '920587237' ? Number(ADOPT) : Number(m[1]) + 1 } : undefined; };

test('roblox: card -> item + exact metrics', () => {
  const c = fromCard({ universeId: 383310974, rootPlaceId: 920587237, name: 'Adopt Me!', playerCount: 268868, totalUpVotes: 9, totalDownVotes: 1 });
  assert.equal(c.item.id, '383310974');
  assert.equal(c.item.url, 'https://www.roblox.com/games/920587237');
  assert.deepEqual(c.metrics.map(m => m.metric), ['ccu', 'likes', 'dislikes']);
  assert.equal(fromCard({ universeId: 1 }), null);
});

test('roblox: placeholder Games API rows are rejected, never stored as zeros', async () => {
  const real = globalThis.fetch;
  const body = o => new Response(JSON.stringify(o));
  globalThis.fetch = async url => {
    url = String(url);
    if (url.includes('get-sort-content')) return body({ games: [{ universeId: 5, name: 'X' }] });
    if (url.includes('/v1/games?')) return body({ data: [{ id: 0, name: '[TITLE UNAVAILABLE]', created: '0001-01-01T05:51:00Z', visits: 0 }] });
    return body({ data: [] });
  };
  try { await assert.rejects(details.fetch(), /placeholder/); } finally { globalThis.fetch = real; }
});

test('roblox: attachIcons populates icons and tolerates thumbnail errors', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).includes('383310974')) {
      return new Response(JSON.stringify({ data: [{ targetId: 383310974, imageUrl: 'https://tr.rbxcdn.com/icon.png' }] }));
    }
    return new Response('err', { status: 503 });
  };
  try {
    const items = [{ id: '383310974', title: 'Adopt Me!' }, { id: '999', title: 'Other', icon: 'https://keep.png' }];
    await attachIcons(items);
    assert.equal(items[0].icon, 'https://tr.rbxcdn.com/icon.png');
    assert.equal(items[1].icon, 'https://keep.png');
  } finally { globalThis.fetch = real; }
});
test('gamedata reader: numbers, ranges, changes', () => {
  assert.equal(parseNum('45.8B'), 45800000000);
  assert.equal(parseNum('$980K'), 980000);
  assert.equal(parseNum('1,234'), 1234);
  assert.equal(parseNum('704,002 avg players'), 704002);
  assert.equal(parseNum('8 min ago'), 8, 'a word starting with m is not a million');
  assert.equal(parseNum('–'), null);
  assert.deepEqual(parseRange('$980K–$7.4M'), [980000, 7400000]);
  assert.deepEqual(parseRange('5.4K-22K'), [5400, 22000]);
  assert.equal(parseRange('–––'), null);
  assert.equal(parseRange('$3M'), null, 'one figure is not a range');
  assert.equal(parseRange('9M–2M'), null);
  assert.equal(parseChange('▼ 48% down on last week'), -48);
  assert.equal(parseChange('▲ 2177% up on last week'), 2177);
  assert.equal(parseChange('–'), null);
  assert.equal(normTitle('[✏️2D TUESDAY] Adopt Me!'), normTitle('Adopt Me!'));
});

test('gamedata reader: board, earnings board and game page -> roblox metrics', () => {
  const board = parseBoard(fx('gamedata-board.html'));
  assert.deepEqual(board.map(r => [r.rank, r.slug, r.src]), [[1, 'anime-pixel-legends', 'roblox'], [2, 'steal-an-egg', 'roblox'], [3, 'adopt-me', 'roblox']]);
  assert.equal(board[2].title, 'Adopt Me!');
  assert.match(board[2].icon, /^https:\/\/tr\.rbxcdn\.com\//);
  assert.deepEqual(boardMetrics(board[2]), [['ccu', 272404, 'exact'], ['ccu_peak_24h', 345519, 'exact'], ['ccu_change_7d_pct', -48, 'exact']]);

  const earnings = parseBoard(fx('gamedata-earnings.html'));
  assert.equal(earnings[1].slug, 'adopt-me');
  assert.deepEqual(earningsMetrics(earnings[1]), [
    ['dev_revenue_month_usd', [980000, 7400000], 'band'], ['player_spend_month_usd', [4900000, 25000000], 'band'],
    ['hours_day', 11000000, 'estimate'], ['ccu_avg_30d', 455131, 'estimate'],
  ]);

  const page = parseGamePage(fx('gamedata-game.html'));
  assert.equal(page.url, 'https://www.roblox.com/games/920587237');
  assert.equal(page.developer, 'Uplift Games');
  assert.equal(page.players, 272404);
  const m = pageMetrics(page);
  assert.equal(m.placeId, '920587237');
  const by = Object.fromEntries(m.metrics.map(x => [x[0], x]));
  assert.equal(by.visits[1], 45821898024, 'the unrounded number under "46B"');
  assert.equal(by.favorites[1], 30010868);
  assert.deepEqual(by.ccu_mobile, ['ccu_mobile', [150000, 200000], 'band']);
  assert.deepEqual(by.dev_revenue_month_usd, ['dev_revenue_month_usd', [980000, 7400000], 'band']);

  assert.deepEqual(parseBoard('<html>redesigned</html>'), []);
  assert.throws(() => parseGamePage('<html>redesigned</html>'), /đổi cấu trúc/);
  assert.throws(() => pageMetrics({ ...page, url: 'https://store.steampowered.com/app/1' }), /đổi cấu trúc/);
});

test('roblox/gamedata: slugs resolved on their page once, ranges stored as band pairs, every game links to its page', async () => {
  const db = memDb();
  const places = { 'adopt-me': '920587237', 'steal-an-egg': '111', 'anime-pixel-legends': '222' };
  const out = await withFetch(url => {
    if (url.includes('/roblox-earnings')) return url.includes('page=2') ? '' : fx('gamedata-earnings.html');
    if (url.includes('gamedata.live/roblox')) return url.includes('page=2') ? '' : fx('gamedata-board.html');
    const slug = url.match(/gamedata\.live\/game\/(.+)$/)?.[1];
    return slug ? fx('gamedata-game.html').replaceAll('920587237', places[slug]) : universeApi(url);
  }, async calls => {
    const res = await gamedata.fetch({ db });
    assert.equal(calls.filter(u => u.includes('gamedata.live')).length, 7, '2 boards x 2 pages + 3 game pages');
    assert.ok(!calls.some(u => /gamedata\.live\/(api|search)/.test(u)), 'robots.txt: /api/ and /search are off limits');
    return res;
  });
  assert.deepEqual(out.items.map(i => i.id).sort(), ['112', '223', ADOPT]);
  assert.equal(cachedIds(db).get('gamedata:adopt-me'), ADOPT);
  const adopt = out.items.find(i => i.id === ADOPT);
  assert.equal(adopt.extra.links.gamedata, 'https://gamedata.live/game/adopt-me');
  assert.equal(adopt.url, 'https://www.roblox.com/games/920587237');
  const m = of(out);
  assert.deepEqual(m.dev_revenue_month_usd_min, [980000, 'band']);
  assert.deepEqual(m.dev_revenue_month_usd_max, [7400000, 'band']);
  assert.deepEqual(m.ccu_console_max, [22000, 'band']);
  assert.deepEqual(m.visits, [45821898024, 'exact']);
  assert.deepEqual(m.ccu_change_7d_pct, [-48, 'exact']);
  assert.deepEqual(m.hours_day, [11000000, 'estimate']);
});

test('roblox: place id -> universe id reuses stored games, then the cache', async () => {
  const db = memDb();
  db.prepare("INSERT INTO games (platform, id, title, url) VALUES ('roblox', '777', 'Known', 'https://www.roblox.com/games/555')").run();
  await withFetch(universeApi, async calls => {
    assert.deepEqual([...await universeIds(db, ['555', '920587237', 920587237])], [['555', '777'], ['920587237', ADOPT]]);
    assert.equal(calls.length, 1, 'only the unknown place asks Roblox');
    await universeIds(db, ['920587237']);
    assert.equal(calls.length, 1, 'second time comes from roblox_ids');
  });
});

test('roblox/ccucheck: 3 unsigned requests, place ids re-keyed to universe ids, chart ranks', async () => {
  const { top, charts, game } = JSON.parse(fx('ccucheck.json'));
  const parsed = parseCcucheck(top, charts, [game]);
  assert.deepEqual(parsed.items.find(i => i.id === '920587237').extra.links, { ccucheck: 'https://ccucheck.com/games/920587237' });
  assert.deepEqual(of(parsed, '920587237').all_time_peak_ccu, [2074446, 'exact']);

  const saved = process.env.CCUCHECK_API_KEY;
  delete process.env.CCUCHECK_API_KEY;
  process.env.APPPULSE_CCUCHECK_DETAILS = '0'; // /games/{id} reads are tested in release-dates.test.js
  try {
    const out = await withFetch((url, init) => {
      if (url.startsWith('https://ccucheck.com/api/v1/')) {
        assert.match(init.headers['user-agent'], /^AppPulse\//);
        assert.equal(init.headers.authorization, undefined);
        return { data: url.includes('/charts') ? charts : url.includes('offset=0') ? top : [] };
      }
      return url.includes('thumbnails') ? { data: [] } : universeApi(url);
    }, async calls => {
      const res = await ccucheck.fetch({ db: memDb() });
      assert.equal(calls.filter(u => u.includes('ccucheck.com')).length, 3, 'unsigned budget is 60/hour: /top x2 + /charts');
      return res;
    });
    assert.ok(out.items.every(i => !['920587237', '17625359962'].includes(i.id)), 'no place id left as an item id');
    const m = of(out);
    assert.deepEqual(m.ccu, [272404, 'exact']);
    assert.deepEqual(m.like_percent, [86.5, 'exact']);
    assert.deepEqual(m.rank_top_earning, [5, 'rank']);
    assert.deepEqual(m.rank_top_playing_now, [3, 'rank']);
    assert.equal(m.likes, undefined, 'votes need /games/{id}, which is only read with a key');
  } finally { delete process.env.APPPULSE_CCUCHECK_DETAILS; if (saved != null) process.env.CCUCHECK_API_KEY = saved; }
});

test('roblox/rotrends + creatorexchange: recorded JSON -> metrics, estimates marked, changed shape rejected', () => {
  const rt = parseRotrends(JSON.parse(fx('rotrends.json')));
  const adopt = rt.items.find(i => i.id === ADOPT);
  assert.equal(adopt.released, '2017-07-14');
  assert.equal(adopt.developer, 'Uplift Games');
  assert.equal(adopt.extra.links.rotrends, `https://www.rotrends.com/game/${ADOPT}`);
  assert.deepEqual(of(rt).avg_session_min, [49.7, 'estimate']);
  assert.deepEqual(of(rt).like_percent, [86.5, 'exact']);
  assert.deepEqual(of(rt).visits, [45821927465, 'exact']);
  assert.throws(() => parseRotrends({ success: true, data: { rows: [] } }), /đổi cấu trúc/);

  const cx = parseCreatorExchange(JSON.parse(fx('creatorexchange.json')), 'top_earning');
  assert.equal(cx.items.find(i => i.id === ADOPT).extra.links.creatorexchange, `https://creatorexchange.io/roblox-game/${ADOPT}`);
  assert.deepEqual(of(cx).revenue_day_robux, [52665558, 'estimate']);
  assert.deepEqual(of(cx).minutes_30d, [19311094505, 'estimate']);
  assert.equal(of(cx).revenue_per_visit_robux[1], 'estimate');
  assert.deepEqual(of(cx).rank_top_earning, [2, 'rank']);
  assert.equal(of(parseCreatorExchange(JSON.parse(fx('creatorexchange.json')), 'most_playing')).rank_top_earning, undefined);
  assert.throws(() => parseCreatorExchange({ ok: true, games: [{ id: 1 }] }, 'top_earning'), /đổi cấu trúc/);
});
