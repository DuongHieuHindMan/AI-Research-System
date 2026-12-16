// Console module: save() must keep the rows of a sub-platform whose source failed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-console-'));
process.env.APPPULSE_PS_DATES_PER_SYNC = '0'; // product pages are tested in release-dates.test.js
const { db } = await import('../src/db.js');
const { default: consoleMod } = await import('../src/modules/console/index.js');
consoleMod.migrate(db);

const game = (platform, id) => ({
  platform, id, title: id, publisher: 'P', genre: 'G', sub_platforms: [], cover: '', hero: '', released: null,
  price: 1, base_price: 2, discount_pct: 50, currency: 'USD', score: null, ratings: null, rank: 1, chart: 'c',
  store_url: '', tags: [], screenshots: [], description: '',
});
const res = (id, items, error = null) => ({ source: { id, label: id }, items, metrics: [], raw: null, error, ms: 1 });
const ids = platform => db.prepare('SELECT id FROM console_games WHERE platform = ? ORDER BY id').all(platform).map(r => r.id);

test('failed or empty source keeps its rows; ok source is replaced', () => {
  consoleMod.sync.save([res('ps', [game('ps', 'a')]), res('xbox', [game('xbox', 'x1')]), res('nintendo', [game('nintendo', 'n1')])]);
  const out = consoleMod.sync.save([res('ps', [game('ps', 'b')]), res('xbox', [], 'boom'), res('nintendo', [])]);
  assert.deepEqual(ids('ps'), ['b']);
  assert.deepEqual(ids('xbox'), ['x1']);
  assert.deepEqual(ids('nintendo'), ['n1']);
  assert.deepEqual(out.report.map(r => r.error), [null, 'boom', null]);
});

test('metricsOf ids are platform-qualified and skip nulls', () => {
  const m = consoleMod.metricsOf({ ...game('ps', 'a'), score: null });
  assert.ok(m.every(x => x.game_id === 'ps:a'));
  assert.deepEqual(m.map(x => x.metric), ['rank', 'price', 'base_price', 'discount_pct']);
  assert.deepEqual(consoleMod.metricsOf({ id: 'x', title: 'X' }, { shared: true }), [], 'reference sources bring their own metric rows');
});

// ---- Reference sources (games + game_metrics). Fixtures: trimmed real responses recorded 2026-12-15 (rawg.json is not recorded, see its _note).
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const { parseBoard, parseGamePage, readBoard } = await import('../src/lib/gamedata.js');
const { titleKey } = await import('../src/modules/console/util.js');
const { listConsoleGames, listPlayers, refDetail, storeEstimates } = await import('../src/modules/console/repo.js');
const { default: gamedata, boardMetrics, pageMetrics } = await import('../src/modules/console/sources/gamedata.js');
const { parse: parseIr } = await import('../src/modules/console/sources/nintendo-ir.js');
const { parse: parseEshop } = await import('../src/modules/console/sources/nintendo-us.js');
const { default: psblog, findArticle, parse: parsePsblog } = await import('../src/modules/console/sources/psblog.js');
const { parse: parseMostPlayed } = await import('../src/modules/console/sources/xbox-mostplayed.js');
const { default: rawg, parse: parseRawg, pickResult } = await import('../src/modules/console/sources/rawg.js');
migrateCore(db);

const fx = f => fs.readFileSync(new URL(`./fixtures/console/${f}`, import.meta.url), 'utf8');
const of = (out, id) => Object.fromEntries(out.metrics.filter(m => m.game_id === id).map(m => [m.metric, [m.value, m.kind]]));
// Replaces fetch with `route(url)` -> body text (null = 404) and makes every pause instant; records the URLs asked.
async function offline(route, fn) {
  const real = globalThis.fetch, realTimeout = globalThis.setTimeout, calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    const body = route(String(url));
    return body == null ? new Response('nope', { status: 404 }) : new Response(body);
  };
  globalThis.setTimeout = (cb, _ms, ...args) => realTimeout(cb, 0, ...args);
  try { return await fn(calls); } finally { globalThis.fetch = real; globalThis.setTimeout = realTimeout; }
}

test('titleKey: one id per game across sources; edition words stay', () => {
  assert.equal(titleKey('Mario Kart™ World'), 'mario-kart-world');
  assert.equal(titleKey('Pokémon™ Pokopia'), titleKey('Pokemon Pokopia'));
  assert.equal(titleKey('Tom Clancy’s Rainbow Six® Siege'), titleKey("Tom Clancy's Rainbow Six Siege"));
  assert.equal(titleKey('Grand Theft Auto V (Xbox One & Xbox Series X|S)'), 'grand-theft-auto-v');
  assert.notEqual(titleKey('God of War Laufey™ Digital Deluxe Edition'), titleKey('God of War Laufey™'));
  assert.equal(titleKey('ゼルダの伝説'), '', 'no Latin letters: the source skips the row');
});

test('console/gamedata: board rows and game page -> ranges, ranks, Steam count, Twitch as a signal', () => {
  const ps = parseBoard(fx('gamedata-board-ps.html'));
  assert.deepEqual(ps.map(r => r.slug), ['grand-theft-auto-vi', 'call-of-duty', 'battle-royale', 'minecraft']);
  const [gta, cod, fortnite] = ps.map(r => boardMetrics(r, 'ps'));
  assert.equal(gta.basis, 'Estimate');
  assert.deepEqual(gta.metrics, [
    ['players_now_ps', [290000, 1100000], 'band'], ['rank_gamedata_ps', 1, 'rank'], ['change_7d_pct', -50, 'estimate'],
    ['steam_ccu', null, 'exact'], ['players_all_devices', null, 'exact'],
  ]);
  assert.equal(cod.basis, 'Steam');
  assert.deepEqual(cod.metrics[0], ['players_now_ps', [66000, 250000], 'band'], 'the Steam count under the range is not read into it');
  assert.deepEqual(cod.metrics[3], ['steam_ccu', 41532, 'exact']);
  assert.equal(fortnite.basis, 'Fortnite');
  assert.deepEqual(fortnite.metrics[4], ['players_all_devices', 219776, 'exact']);

  const page = parseGamePage(fx('gamedata-game.html'));
  assert.equal(page.twitch, 28728);
  assert.equal(page.players, null, 'Twitch viewers are never reported as players');
  const m = pageMetrics(page);
  assert.deepEqual(m.platforms, { ps: true, xbox: true });
  assert.deepEqual(m.metrics, [
    ['twitch_viewers', 28728, 'exact'], ['players_now_all', [430000, 1700000], 'band'],
    ['players_now_ps', [290000, 1100000], 'band'], ['players_now_xbox', [140000, 570000], 'band'], ['copies_sold', 17000000, 'estimate'],
  ]);
  assert.throws(() => parseGamePage('<html>redesigned</html>'), /đổi cấu trúc/);
});

test('console/gamedata: 3 boards + top game pages, a game on two boards is one item, robots.txt paths untouched', async () => {
  const out = await offline(url => {
    if (url.includes('?page=2')) return ''; // past the last page
    if (url.endsWith('/playstation')) return fx('gamedata-board-ps.html');
    if (url.endsWith('/switch')) return fx('gamedata-board-switch.html');
    if (url.endsWith('/xbox')) return '<html>no table today</html>';
    return url.includes('/game/grand-theft-auto-vi') ? fx('gamedata-game.html') : null; // other game pages fail: boards still stand
  }, async calls => {
    const res = await gamedata.fetch();
    assert.equal(calls.length, 3 + 2 + 6, '3 boards + a page 2 for the 2 boards that had rows + one page per listed game (6 here, capped at 15)');
    assert.ok(!calls.some(u => /gamedata\.live\/(api|search)/.test(u)));
    return res;
  });
  assert.equal(out.items.length, 6);
  const minecraft = out.items.find(i => i.id === 'minecraft');
  assert.deepEqual(minecraft.extra.platforms, { ps: true, switch: true });
  const gta = out.items.find(i => i.id === 'grand-theft-auto-vi');
  assert.equal(gta.extra.links.gamedata, 'https://gamedata.live/game/grand-theft-auto-vi');
  assert.deepEqual(gta.extra.platforms, { ps: true, xbox: true }, 'the page adds the platform its board was missing');
  assert.equal(gta.developer, 'Rockstar Games');
  const m = of(out, 'grand-theft-auto-vi');
  assert.deepEqual(m.players_now_ps_min, [290000, 'band']);
  assert.deepEqual(m.players_now_xbox_max, [570000, 'band']);
  assert.deepEqual(m.twitch_viewers, [28728, 'exact']);
  const keys = out.metrics.map(x => `${x.game_id}|${x.metric}`);
  assert.equal(new Set(keys).size, keys.length, 'no metric repeated for a game');
  await assert.rejects(offline(() => '<html>redesigned</html>', () => gamedata.fetch()), /console nào/);
});

test('console/nintendo-ir + nintendo-us + xbox-mostplayed: recorded answers -> items and metrics, changed shape rejected', () => {
  const ir = parseIr(fx('nintendo-ir.html'));
  assert.equal(ir.asOf, 'September 30, 2026');
  assert.deepEqual(ir.rows[0], { title: 'Mario Kart World', units: 16480000 });
  assert.throws(() => parseIr('<html>redesigned</html>'), /cấu trúc/);

  const shop = parseEshop(JSON.parse(fx('nintendo-us.json')));
  assert.deepEqual(shop.items.map(i => i.id), ['pokemon-pokopia', 'minecraft', 'mario-kart-8-deluxe'], 'Minecraft on Switch and Switch 2 is one game');
  assert.deepEqual(of(shop, 'minecraft'), { rank_eshop_us: [7, 'rank'], rank_eshop_us_trending: [4, 'rank'], price_eshop_us: [29.99, 'exact'] });
  const pokopia = shop.items[0];
  assert.equal(pokopia.released, '2026-03-05');
  assert.equal(pokopia.extra.links['nintendo-us'], 'https://www.nintendo.com/us/store/products/pokemon-pokopia-switch-2/');
  assert.throws(() => parseEshop({ hits: [] }), /cấu trúc/);

  const played = parseMostPlayed(JSON.parse(fx('xbox-mostplayed.json')));
  assert.deepEqual(played.metrics.map(m => [m.game_id, m.value, m.kind]), [
    ['grand-theft-auto-vi-ultimate-edition', 1, 'rank'], ['grand-theft-auto-vi', 2, 'rank'], ['grand-theft-auto-v', 4, 'rank'],
  ], 'a second product of the same title keeps the better rank');
  assert.match(played.items[1].extra.links['xbox-mostplayed'], /^https:\/\/www\.xbox\.com\/en-US\/games\/store\/-\/9NP019G7NZXT$/);
  assert.throws(() => parseMostPlayed({ channels: {} }), /cấu trúc/);
});

test('console/psblog: article found in the sitemap, each table a rank list, disallowed paths never asked', async () => {
  const url = 'https://blog.playstation.com/2026/12/07/playstation-store-november-2026s-top-downloads/';
  assert.equal(findArticle(fx('psblog-sitemap.xml')), url);
  assert.equal(findArticle('<urlset></urlset>'), undefined);
  const { month, lists } = parsePsblog(fx('psblog.html'));
  assert.equal(month, 'November 2026');
  assert.deepEqual(lists.map(l => [l.metric, l.titles.length]), [
    ['rank_psstore_ps5_us', 20], ['rank_psstore_ps5_eu', 20], ['rank_psstore_ps4_us', 3], ['rank_psstore_ps4_eu', 3],
    ['rank_psstore_psvr2_us', 3], ['rank_psstore_psvr2_eu', 3], ['rank_psstore_f2p_us', 3], ['rank_psstore_f2p_eu', 3],
  ], '"Free to Play (PS5 + PS4)" is its own list, not PS5');
  assert.throws(() => parsePsblog('<html>redesigned</html>'), /cấu trúc/);

  const out = await offline(u => (u.includes('wp-sitemap-posts-recent') ? fx('psblog-sitemap.xml') : u === url ? fx('psblog.html') : null), async calls => {
    const res = await psblog.fetch();
    assert.deepEqual(calls, ['https://blog.playstation.com/wp-sitemap-posts-recent.xml', url]);
    return res;
  });
  assert.deepEqual(of(out, 'grand-theft-auto-vi'), { rank_psstore_ps5_us: [1, 'rank'], rank_psstore_ps5_eu: [1, 'rank'] });
  assert.deepEqual(of(out, 'fortnite'), { rank_psstore_f2p_us: [2, 'rank'], rank_psstore_f2p_eu: [1, 'rank'] });
  assert.deepEqual(out.items.find(i => i.id === 'fortnite').extra, { links: { psblog: url }, asof: { psblog: 'November 2026' }, platforms: { ps: true } });
});

test('console/rawg: silent without a key; with one, only an exact title match is taken', async () => {
  const saved = process.env.RAWG_API_KEY;
  delete process.env.RAWG_API_KEY;
  try {
    await offline(() => null, async calls => {
      assert.deepEqual(await rawg.fetch({ db, platform: consoleMod }), []);
      assert.equal(calls.length, 0);
    });
  } finally { if (saved != null) process.env.RAWG_API_KEY = saved; }
  const { search, detail } = JSON.parse(fx('rawg.json'));
  const hit = pickResult(search, 'mario-kart-world');
  assert.equal(hit.id, 900002, '"Mario Kart World Tour" comes first but is another game');
  assert.equal(pickResult(search, 'mario-kart'), undefined);
  const out = parseRawg({ ...hit, ...detail }, { id: 'mario-kart-world', title: 'Mario Kart World' });
  assert.deepEqual(out.items[0], { id: 'mario-kart-world', title: 'Mario Kart World', released: '2025-06-05', genre: 'Racing', developer: 'Nintendo', extra: { links: { rawg: 'https://rawg.io/games/mario-kart-world' } } });
  assert.deepEqual(out.metrics, [{ game_id: 'mario-kart-world', metric: 'metacritic', value: 86, kind: 'exact' }]);
});

test('store rows stay in console_games, reference rows go to games + game_metrics and link back by title', async () => {
  const ref = (id, extra, metrics) => ({
    id, label: id, shared: true,
    fetch: async () => ({ items: [{ id: 'grand-theft-auto-vi', title: 'Grand Theft Auto VI', extra }], metrics: metrics.map(([metric, value, kind]) => ({ game_id: 'grand-theft-auto-vi', metric, value, kind })) }),
  });
  const p = {
    ...consoleMod,
    sources: [
      { id: 'ps', label: 'ps', fetch: async () => [{ ...game('ps', 'PPSA1'), title: 'Grand Theft Auto VI™' }, game('ps', 'other')] },
      ref('gamedata', { links: { gamedata: 'https://gamedata.live/game/grand-theft-auto-vi' }, platforms: { ps: true } }, [['players_now_ps_min', 290000, 'band'], ['players_now_ps_max', 1100000, 'band'], ['rank_gamedata_ps', 1, 'rank']]),
      ref('psblog', { links: { psblog: 'https://blog.playstation.com/x/' }, platforms: { ps: true } }, [['rank_psstore_ps5_us', 1, 'rank']]),
      { id: 'down', label: 'down', shared: true, fetch: async () => { throw new Error('boom'); } },
    ],
  };
  const out = await runPlatformSync(p);
  assert.deepEqual(out.report.map(r => [r.platform, r.count, r.error]), [['ps', 2, null], ['gamedata', 1, null], ['psblog', 1, null], ['down', 0, 'boom']]);
  assert.deepEqual(ids('ps'), ['PPSA1', 'other'], 'reference items never reach console_games');
  assert.deepEqual(db.prepare("SELECT id FROM games WHERE platform = 'console'").all().map(r => r.id), ['grand-theft-auto-vi']);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_metrics WHERE platform = 'console' AND game_id = 'ps:PPSA1'").get().n, 4, 'store metrics as before');

  const players = listPlayers(p, new URLSearchParams({ sub: 'ps' }));
  assert.equal(players.total, 1);
  assert.equal(players.rows[0].store, 'ps:PPSA1');
  assert.deepEqual(players.counts, { ps: 1, xbox: 0, switch: 0 });
  assert.equal(players.sources.gamedata, 'gamedata');
  assert.equal(listPlayers(p, new URLSearchParams({ sub: 'xbox' })).total, 0, 'a game without the estimate is not listed');
  const day = players.rows[0].metrics.players_now_ps_max.day;
  assert.deepEqual(storeEstimates(p).rows, { 'ps:PPSA1': { id: 'grand-theft-auto-vi', lo: 290000, hi: 1100000, source: 'gamedata', day } });

  const detail = refDetail(p, new URLSearchParams({ title: 'Grand Theft Auto VI™' }));
  assert.deepEqual(Object.keys(detail.extra.links), ['gamedata', 'psblog'], 'each source keeps its link');
  assert.deepEqual(detail.history.map(h => `${h.source}:${h.metric}:${h.kind}`), [
    'gamedata:players_now_ps_max:band', 'gamedata:players_now_ps_min:band', 'gamedata:rank_gamedata_ps:rank', 'psblog:rank_psstore_ps5_us:rank',
  ]);
  assert.match(detail.labels.players_now_ps, /ước lượng/);
  assert.equal(refDetail(p, new URLSearchParams({ title: 'Unknown Game' })).id, null);
});

// ---- Store sources page through the whole catalog (offline: mocked stores, no real request).
const { default: psStore } = await import('../src/modules/console/sources/ps.js');
const { default: xboxStore } = await import('../src/modules/console/sources/xbox.js');
const { default: nintendoStore } = await import('../src/modules/console/sources/nintendo.js');
const json = o => JSON.stringify(o);
const psProduct = id => ({ id, name: `Game ${id}`, price: { basePrice: '$9.99', discountedPrice: '$9.99' }, platforms: ['PS5'] });
// Store answering categoryGridRetrieve: `lists[categoryId]` = ids in the store's order; failAt = [categoryId, offset] answers 404.
const psRoute = (lists, failAt) => url => {
  const v = JSON.parse(new URL(url).searchParams.get('variables'));
  if (failAt && failAt[0] === v.id && failAt[1] === v.pageArgs.offset) return null;
  const ids = lists[v.id];
  return json({ data: { categoryGridRetrieve: { pageInfo: { totalCount: ids.length, offset: v.pageArgs.offset, size: v.pageArgs.size, isLast: false }, products: ids.slice(v.pageArgs.offset, v.pageArgs.offset + v.pageArgs.size).map(psProduct) } } });
};
const F2P = '30749d2c-738f-4c36-9d6b-7ed517cca9ee', BEST = '4cbf39e2-5749-4970-ba81-93a489e4570c';
const seq = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

test('console/ps: pages of 100 until totalCount; Free-to-Play first, rank = place in the store order, duplicates dropped', async () => {
  const lists = { [F2P]: seq('f', 120), [BEST]: [...seq('f', 20), ...seq('b', 210)] }; // Best Sellers repeats 20 free games
  const items = await offline(psRoute(lists), async calls => {
    const out = (await psStore.fetch({ db })).items;
    assert.equal(calls.length, 2 + 3, '120 -> 2 pages, 230 -> 3 pages');
    assert.ok(calls.every(u => JSON.parse(new URL(u).searchParams.get('variables')).pageArgs.size === 100));
    return out;
  });
  assert.equal(items.length, 120 + 210);
  assert.deepEqual(items.filter(g => g.chart === 'PS Store Free-to-Play').map(g => g.rank), Array.from({ length: 120 }, (_, i) => i + 1));
  const b20 = items.find(g => g.id === 'b0');
  assert.deepEqual([b20.chart, b20.rank], ['PS Store Best Sellers', 21], 'rank counts the 20 repeated games too: it is the store position');
  assert.equal(new Set(items.map(g => g.id)).size, items.length);
});

test('console/ps: a failing page fails the source (old rows stay); a stale category id is reported, not silently empty', async () => {
  const lists = { [F2P]: seq('f', 120), [BEST]: seq('b', 230) };
  await assert.rejects(offline(psRoute(lists, [BEST, 200]), () => psStore.fetch({ db })), /HTTP 404/);
  await assert.rejects(offline(psRoute({ [F2P]: seq('x', 50), [BEST]: seq('x', 50) }), () => psStore.fetch({ db })), /không có game mới/);
  const kept = consoleMod.sync.save([res('ps', [])]);
  assert.equal(kept.report[0].count, 0);
  assert.ok(ids('ps').length > 0, 'a source that failed hands save() no items: the previous rows stay');
});

test('console/xbox: every SIGL id, displaycatalog in chunks of 20, rank = SIGL order; a failing chunk fails the source', async () => {
  const sigl = seq('X', 45);
  const route = failChunk => url => {
    if (url.includes('catalog.gamepass.com')) return json([{ siglId: 'f6f1' }, ...sigl.map(id => ({ id }))]);
    const asked = decodeURIComponent(new URL(url).searchParams.get('bigIds')).split(',');
    if (failChunk && asked[0] === failChunk) return null;
    return json({ Products: asked.map(id => ({ ProductId: id, LocalizedProperties: [{ ProductTitle: `T ${id}` }] })) });
  };
  const items = await offline(route(), async calls => {
    const out = await xboxStore.fetch();
    assert.equal(calls.length, 1 + 3, '45 ids -> 20 + 20 + 5');
    return out;
  });
  assert.deepEqual(items.map(g => g.rank), Array.from({ length: 45 }, (_, i) => i + 1));
  assert.equal(new Set(items.map(g => g.chart)).size, 1);
  await assert.rejects(offline(route('X20'), () => xboxStore.fetch()), /HTTP 404/);
});

test('console/nintendo: start/rows pages until numFound; Deals first, the catalog list repeats none of them; a failing page fails the source', async () => {
  const deals = seq('d', 1200), all = [...seq('d', 100), ...seq('a', 2200)]; // the catalog list contains 100 of the deals
  const route = failStart => url => {
    const u = new URL(url), start = Number(u.searchParams.get('start')), rows = Number(u.searchParams.get('rows'));
    const list = u.searchParams.get('fq').includes('price_has_discount_b') ? deals : all;
    if (failStart === start && list === all) return null;
    return json({ response: { numFound: list.length, start, docs: list.slice(start, start + rows).map(fs_id => ({ fs_id, title: `T ${fs_id}`, price_sorting_f: 10 })) } });
  };
  const items = await offline(route(), async calls => {
    const out = await nintendoStore.fetch();
    assert.equal(calls.length, 2 + 3, '1200 -> 2 pages, 2300 -> 3 pages');
    return out;
  });
  assert.equal(items.length, 1200 + 2200);
  assert.equal(items.filter(g => g.chart === 'Nintendo Switch Deals').length, 1200);
  assert.equal(items.find(g => g.id === 'a0').rank, 101, 'rank = place in the catalog list, deals included');
  await assert.rejects(offline(route(1000), () => nintendoStore.fetch()), /HTTP 404/);
});

test('listConsoleGames: SQL paging, sort with nulls last, filters and q on a few thousand rows', () => {
  db.exec("DELETE FROM console_games");
  const ins = db.prepare("INSERT INTO console_games (platform, id, title, publisher, genre, price, discount_pct, score, rank, chart) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'c')");
  db.exec('BEGIN');
  for (let i = 0; i < 3000; i++) ins.run(['ps', 'xbox', 'nintendo'][i % 3], `g${i}`, `Game ${i}${i % 100 === 0 ? ' 100%_off' : ''}`, 'Pub', i % 2 ? 'Action' : '', i % 4 ? 5 : 0, i % 5 ? 0 : 20, i % 7 ? null : 4.5, i + 1);
  db.exec('COMMIT');
  const get = o => listConsoleGames(new URLSearchParams(o));
  const first = get({});
  assert.deepEqual([first.total, first.pageSize, first.rows.length, first.rows[0].rank, first.counts], [3000, 50, 50, 1, { ps: 1000, xbox: 1000, nintendo: 1000 }]);
  assert.equal(get({ page: '60' }).rows.length, 50);
  assert.equal(get({ page: '61' }).rows.length, 0);
  assert.deepEqual(get({ platform: 'xbox' }).rows.slice(0, 2).map(g => g.rank), [2, 5]);
  const byScore = get({ sort: 'score', dir: 'desc' });
  assert.equal(byScore.rows[0].score, 4.5);
  assert.equal(get({ sort: 'score', dir: 'desc', page: '60' }).rows.at(-1).score, null, 'no score: last');
  assert.equal(get({ sort: 'title', dir: 'desc' }).rows[0].title, 'Game 999');
  assert.equal(get({ pricing: 'free' }).total, 750);
  assert.equal(get({ pricing: 'discount' }).total, 600);
  assert.equal(get({ genre: 'Game' }).total, 1500, 'a row without a genre is listed as Game');
  assert.deepEqual(get({}).genres, ['Action', 'Game']);
  assert.equal(get({ q: '100%_off' }).total, 30, '% and _ in the search text are not wildcards');
  assert.equal(get({ q: 'GAME 2999' }).rows[0].id, 'g2999');
});

test('gamedata readBoard: every page until the site repeats its last page (it clamps past the end)', async () => {
  const page = n => `<table class="board"><thead><tr><th>#</th><th>Game</th></tr></thead><tbody><tr><td>${n}</td><td><a href="/game/g${n}"><span class="t">G${n}</span></a></td></tr></tbody></table>`;
  const rows = await offline(url => page(Math.min(Number(url.match(/page=(\d+)/)?.[1] ?? 1), 3)), () => readBoard('/switch'));
  assert.deepEqual(rows.map(r => r.rank), [1, 2, 3]);
});
