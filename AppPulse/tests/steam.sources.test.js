// Steam sources, offline: every parser on a trimmed real answer recorded 2026-12-16 (tests/fixtures/steam), the paging /
// cursor / failure rules with a stubbed fetch, save() merging, and the per-list API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-steamsrc-'));
Object.assign(process.env, { APPPULSE_STEAM_STORE_PAUSE_MS: '1', APPPULSE_GAMALYTIC_PAUSE_MS: '1', APPPULSE_GAMEDATA_STEAM_PAUSE_MS: '1', APPPULSE_STEAM_DETAILS_PAUSE_MS: '1', APPPULSE_MARKAN_PAUSE_MS: '1', APPPULSE_MARKAN_GAMES: '2' });
const F = f => fs.readFileSync(new URL(`./fixtures/steam/${f}`, import.meta.url), 'utf8');
const J = f => JSON.parse(F(f));
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const steam = (await import('../src/modules/steam/index.js')).default;
const repo = await import('../src/modules/steam/repo.js');
const util = await import('../src/modules/steam/util.js');
const { parseBrowse } = await import('../src/modules/steam/browse.js');
const { parseSpy } = await import('../src/modules/steam/spy.js');
const charts = (await import('../src/modules/steam/sources/steam-charts.js')).default, chartsParse = (await import('../src/modules/steam/sources/steam-charts.js')).parse;
const { parseRows, build: buildStore, default: store } = await import('../src/modules/steam/sources/steam-store.js');
const { crawl, readCursor } = await import('../src/modules/steam/sources/steamspy-all.js');
const { default: gamalytic, parse: gamalyticParse } = await import('../src/modules/steam/sources/gamalytic.js');
const { default: gamedata, parse: gamedataParse } = await import('../src/modules/steam/sources/gamedata.js');
const { parse: markanParse } = await import('../src/modules/steam/sources/markan.js');
const { default: details, build: detailsBuild } = await import('../src/modules/steam/sources/steam-details.js');
const { parseBoard } = await import('../src/lib/gamedata.js');
migrateCore(db);
steam.migrate(db);
steam.sources = [charts, store, gamalytic, gamedata].map(s => ({ label: s.id, ...s }));

const tagNames = new Map(J('tags.json').response.tags.map(t => [t.tagid, t.name]));
const browse = parseBrowse(J('browse.json'), tagNames);

// fetch stub: routes[url substring] -> () => body | Response; setTimeout fires at once so the retry waits cost nothing
async function withFetch(routes, fn) {
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout, calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    const hit = Object.entries(routes).find(([k]) => String(url).includes(k));
    if (!hit) throw new Error(`unexpected request ${url}`);
    const v = typeof hit[1] === 'function' ? hit[1](String(url), calls.length) : hit[1];
    if (v instanceof Response) return v;
    return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200 });
  };
  globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, 0, ...a);
  try { return await fn(calls); } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; }
}

test('util: owner bands, store dates, tones, entities, knobs', () => {
  assert.deepEqual(util.parseOwnersBand('1,000,000 .. 2,000,000'), [1e6, 2e6]);
  assert.equal(util.parseOwnersBand('garbage'), null);
  assert.equal(util.parseStoreDate('Dec 15, 2026'), '2026-12-15');
  assert.equal(util.parseStoreDate('Coming soon'), null);
  assert.equal(util.toneOf('Mostly Negative'), 'negative');
  assert.equal(util.decode('HELLDIVERS&trade; 2 &amp; &#39;x&#39;'), "HELLDIVERS™ 2 & 'x'");
  process.env.K_TEST = 'all'; assert.equal(util.knob('K_TEST', 5), Infinity);
  process.env.K_TEST = '7'; assert.equal(util.knob('K_TEST', 5), 7);
  delete process.env.K_TEST; assert.equal(util.knob('K_TEST'), Infinity);
});

test('browse: names, release date, tags by weight, review summary; a delisted app is reported missing', () => {
  assert.equal(browse.items[0].title, 'Counter-Strike 2');
  assert.equal(browse.items[0].released, '2012-08-21');
  assert.equal(browse.items[0].review_tone, 'positive');
  assert.ok(browse.items[0].tags.includes('FPS'));
  assert.deepEqual(browse.missing, ['99999999']);
  assert.throws(() => parseBrowse({ response: {} }), /store_items/);
});

test('steam-charts: both lists -> ranks, exact CCU metrics, lists in rank order; changed shape throws', () => {
  const out = chartsParse(J('charts-most-played.json'), J('charts-ccu.json'), new Map(browse.items.map(i => [i.id, i])));
  assert.deepEqual(out.lists['charts-played'].slice(0, 2), ['730', '570']);
  const cs = out.items.find(i => i.id === '730');
  assert.equal(cs.ranks.length, 2);
  assert.equal(cs.ccu, 1150279);
  const m = Object.fromEntries(out.metrics.filter(x => x.game_id === '730').map(x => [x.metric, x]));
  assert.deepEqual([m.rank_most_played.kind, m.ccu_live.kind, m.ccu_peak.kind], ['rank', 'exact', 'exact']);
  assert.ok(out.items.every(i => i.title), 'an app whose name no source gave is not listed');
  assert.throws(() => chartsParse({ response: {} }, J('charts-ccu.json')), /GetMostPlayedGames/);
});

test('steamspy: owners band + mid, metrics, unnamed ids skipped; an error text or {} is not a list', () => {
  const top = parseSpy(J('steamspy-top.json'), 'steamspy');
  assert.equal(top.items[0].owners_est, 35e6);
  const m = top.metrics.filter(x => x.game_id === top.ids[0]).map(x => x.metric);
  assert.deepEqual(m, ['ccu_peak', 'owners_min', 'owners_max', 'reviews_positive', 'reviews_negative', 'price', 'playtime_avg', 'playtime_median']);
  assert.equal(top.metrics.find(x => x.metric === 'owners_min').kind, 'band');
  assert.deepEqual(parseSpy(J('steamspy-all-page.json'), 'steamspy-all').ids, ['10', '50', '70'], 'the unnamed app is dropped');
  assert.throws(() => parseSpy('Connection failed: Too many connections'), /không phải danh sách/);
  assert.equal(parseSpy({}, 'x').ids.length, 0);
});

test('steamspy-all cursor: pages advance, a failed page is queued and retried first, 3 failures drop it, an empty page ends the round', async () => {
  const page = n => ({ items: [{ id: `p${n}` }], metrics: [], ids: [`p${n}`] });
  const run = (getPage, cursor, pages = 3) => crawl(getPage, cursor, { pages, pause: async () => {} });
  let out = await run(async n => page(n), readCursor({}));
  assert.deepEqual([out.read, out.state['spyall.next']], [[0, 1, 2], '3']);
  out = await run(async n => { if (n === 4) throw new Error('Too many connections'); return page(n); }, readCursor(out.state));
  assert.deepEqual([out.read, out.failed, out.state['spyall.retry']], [[3, 5], [4], '{"4":1}']);
  out = await run(async n => page(n), readCursor(out.state), 2);
  assert.deepEqual(out.read, [4, 6], 'the failed page goes first');
  assert.equal(out.state['spyall.retry'], '{}');
  let st = { 'spyall.next': '9', 'spyall.retry': '{"2":2}' };
  out = await run(async n => { if (n === 2) throw new Error('500'); return page(n); }, readCursor(st), 2);
  assert.equal(out.state['spyall.retry'], '{}', 'dropped after 3 failures');
  out = await run(async n => (n >= 11 ? { items: [], metrics: [], ids: [] } : page(n)), readCursor({ 'spyall.next': '10' }), 5);
  assert.deepEqual([out.read, out.end, out.state['spyall.next']], [[10], true, '0']);
  out = await run(async () => { throw new Error('Connection failed'); }, readCursor({}), 2);
  assert.deepEqual([out.read, out.failed, out.state['spyall.next'], out.state['spyall.retry']], [[], [0, 1], '2', '{"0":1,"1":1}'], 'all pages failing still moves the failure counts on');
});

test('steam-store: rows -> price, discount, release, review summary; bundles skipped; chart ranks and metrics', () => {
  const rows = parseRows(J('store-topsellers.json').results_html);
  assert.deepEqual(rows.map(r => r.id), ['5246700', '2694490', '553850']);
  assert.match(rows[0].capsule, /^https:\/\/shared\.fastly\.steamstatic\.com\/.*\/5246700\/.*capsule_231x87\.jpg$/);
  assert.equal(rows[0].review_count, undefined, 'the row\'s review text is English-only: not taken');
  assert.equal(rows[2].title, 'HELLDIVERS™ 2');
  const sale = parseRows(J('store-discounted.json').results_html)[1];
  assert.deepEqual([sale.price, sale.base_price, sale.discount_pct], [19.99, 39.99, 50]);
  assert.equal(parseRows('<a href="x" data-ds-bundleid="5"><span class="title">Bundle</span></a>').length, 0);
  const out = buildStore({ sellers: [...rows, rows[0]], trending: [rows[1]] });
  assert.deepEqual(out.lists, { sellers: ['5246700', '2694490', '553850'], trending: ['2694490'] }, 'a repeated row keeps its first rank');
  assert.deepEqual(out.items.find(i => i.id === '2694490').ranks.map(r => r.rank), [2, 1]);
  assert.equal(out.metrics.filter(m => m.metric === 'rank_top_sellers').length, 3);
});

test('steam-store: pages until total_count; an empty page before it fails the source', async () => {
  const page = J('store-topsellers.json');
  const html = n => page.results_html.replaceAll('data-ds-appid="', `data-ds-appid="${n}`); // distinct ids per page
  const body = (url, total) => ({ ...page, total_count: total, results_html: new URL(url).searchParams.get('start') === '0' ? page.results_html : html(new URL(url).searchParams.get('start')) });
  await withFetch({ 'search/results': url => body(url, 150) }, async calls => {
    const out = await store.fetch();
    assert.equal(calls.length, 4, '2 pages of 100 for each of the two charts');
    assert.ok(out.lists.sellers.length >= 3 && out.lists.trending.length >= 3);
  });
  await withFetch({ 'search/results': url => ({ ...body(url, 150), results_html: new URL(url).searchParams.get('start') === '0' ? page.results_html : '' }) }, async () => {
    await assert.rejects(store.fetch(), /rỗng/);
  });
  await withFetch({ 'search/results': () => ({ nope: 1 }) }, async () => { await assert.rejects(store.fetch(), /results_html/); });
});

test('gamalytic: copies sold as an estimate; pages to `pages`; a failing page fails the source; changed shape throws', async () => {
  const one = gamalyticParse(J('gamalytic-list.json'));
  assert.equal(one.items[0].copies_est, 367866598);
  assert.deepEqual(one.metrics[0], { game_id: '730', metric: 'copies_sold', value: 367866598, kind: 'estimate' });
  assert.equal(one.items[0].released, '2012-08-21');
  assert.throws(() => gamalyticParse({ result: 'x' }), /result\/pages/);
  const list = J('gamalytic-list.json');
  const page = n => ({ ...list, pages: 2, result: list.result.map(r => ({ ...r, steamId: r.steamId + n * 1e7 })) });
  await withFetch({ 'steam-games/list': url => page(Number(new URL(url).searchParams.get('page'))) }, async calls => {
    const out = await gamalytic.fetch();
    assert.equal(calls.length, 2);
    assert.equal(out.items.length, 6);
  });
  await withFetch({ 'steam-games/list': url => (url.includes('page=1') ? new Response('x', { status: 500 }) : page(0)) }, async () => {
    const out = await gamalytic.fetch(); // nothing is deleted, so the pages read stay, noted in the report
    assert.equal(out.items.length, 3);
    assert.match(out.note, /dừng ở trang 1\/2/);
  });
  await withFetch({ 'steam-games/list': () => new Response('x', { status: 500 }) }, async () => { await assert.rejects(gamalytic.fetch(), /HTTP 500/); });
});

test('gamedata /sales: appid from the capsule, ranges as bands + mid on the item, pages until an empty one', async () => {
  const rows = parseBoard(F('gamedata-sales.html'));
  const out = gamedataParse(rows);
  assert.equal(out.items.length, 3);
  assert.deepEqual(out.items[0], { id: '3241660', title: 'R.E.P.O.', copies_est: 14600000, revenue_sales_est: 89500000, links: { gamedata: 'https://gamedata.live/game/r-e-p-o' } });
  assert.deepEqual(out.metrics.filter(m => m.game_id === '3241660').map(m => [m.metric, m.kind]), [['copies_sold_min', 'band'], ['copies_sold_max', 'band'], ['revenue_min', 'band'], ['revenue_max', 'band'], ['reviews_total', 'exact']]);
  assert.equal(gamedataParse([{ ...rows[0], icon: 'https://x/y.png' }]).skipped, 1);
  assert.throws(() => gamedataParse([{ ...rows[0], cols: { Game: 'x' } }]), /Copies sold/);
  await withFetch({ 'gamedata.live/sales': url => (url.endsWith('page=1') ? F('gamedata-sales.html') : '<table class="board"><thead><tr><th>#</th></tr></thead></table>') }, async calls => {
    const r = await gamedata.fetch();
    assert.equal(calls.length, 2);
    assert.equal(r.items.length, 3);
  });
  await withFetch({ 'gamedata.live/sales': url => (url.endsWith('page=1') ? F('gamedata-sales.html') : new Response('x', { status: 500 })) }, async calls => {
    const r = await gamedata.fetch();
    assert.equal(r.items.length, 3);
    assert.equal(calls.length, 4, 'page 1, then page 2 tried 3 times');
    assert.match(r.note, /dừng ở trang 2/);
  });
  await withFetch({ 'gamedata.live/sales': () => '<html>nothing</html>' }, async () => { await assert.rejects(gamedata.fetch(), /không đọc được/); });
});

test('markan: copies and net revenue ranges from the page description; no estimate -> null', () => {
  assert.deepEqual(markanParse(F('markan-game.html')), { title: "Baldur's Gate 3", copies: [2e7, 1e8], revenue: [539e6, 2.7e9] });
  assert.equal(markanParse('<meta name="description" content="Some game: free to play">'), null);
});

test('steam-details: oldest-first pending apps in batches, delisted apps stamped, a failed batch keeps the earlier ones', async () => {
  db.exec("INSERT INTO steam_games (id, title, developer, ccu) VALUES ('730', 'cs', '', 9), ('570', 'dota', '', 8), ('99999999', 'gone', '', 1)");
  await withFetch({ GetTagList: J('tags.json'), 'GetItems/v1': () => J('browse.json') }, async calls => {
    const out = await details.fetch({ db });
    assert.equal(calls.length, 2, 'one tag list + one batch of 3');
    assert.ok(out.items.find(i => i.id === '730').tags.length);
    assert.ok(out.items.find(i => i.id === '99999999').details_at, 'delisted apps are stamped too');
    assert.ok(out.metrics.some(m => m.metric === 'reviews_total' && m.game_id === '730'));
  });
  assert.deepEqual(detailsBuild({ items: [], missing: ['1'] }, 'T').items, [{ id: '1', details_at: 'T' }]);
  await withFetch({ GetTagList: J('tags.json'), 'GetItems/v1': () => new Response('x', { status: 403 }) }, async () => { await assert.rejects(details.fetch({ db }), /HTTP 403/); });
  db.exec("DELETE FROM steam_games");
});

// ---- save(): merging, priorities, lists, state, sparse metrics (through the real runner)
const fake = (id, out, extra = {}) => ({ id, label: id, order: 1, fetch: async () => out, ...extra });
const platformOf = sources => ({ ...steam, sources });
const item = (id, o = {}) => ({ id, title: `Game ${id}`, developer: 'D', ...o });

test('save: two sources fill one row; ccu / copies / revenue follow the source priority whatever the run order', async () => {
  const a = fake('steamspy', { items: [item('1', { ccu: 50, owners_est: 1000, price: 10 })], metrics: [{ game_id: '1', metric: 'ccu_peak', value: 50, kind: 'exact' }] });
  const b = fake('steam-charts', { items: [item('1', { ccu: 70, tags: ['FPS'] })], metrics: [] });
  await runPlatformSync(platformOf([a, b]));
  assert.equal(db.prepare("SELECT ccu FROM steam_games WHERE id = '1'").get().ccu, 70);
  await runPlatformSync(platformOf([fake('steamspy', { items: [item('1', { ccu: 99 })], metrics: [] })]));
  const row = db.prepare("SELECT * FROM steam_games WHERE id = '1'").get();
  assert.deepEqual([row.ccu, row.ccu_src, row.owners_est, row.tags_json], [70, 'steam-charts', 1000, '["FPS"]'], 'a lower-priority source never overwrites, a missing field never blanks');
  assert.equal(row.revenue_est, 6500, 'owners x price x 0.65');
  await runPlatformSync(platformOf([fake('gamedata', { items: [item('1', { copies_est: 400, revenue_sales_est: 4000 })], metrics: [] })]));
  await runPlatformSync(platformOf([fake('gamalytic', { items: [item('1', { copies_est: 300 })], metrics: [] }), fake('markan', { items: [item('1', { copies_est: 350, revenue_sales_est: 1 })], metrics: [] })]));
  const r2 = db.prepare("SELECT copies_est, copies_src, revenue_sales_est, revenue_src FROM steam_games WHERE id = '1'").get();
  assert.deepEqual({ ...r2 }, { copies_est: 300, copies_src: 'gamalytic', revenue_sales_est: 4000, revenue_src: 'gamedata' });
});

test('save: a list is replaced only by a source that answered with ids; a failed source keeps rows and lists; the cursor is stored on success only', async () => {
  const lists = { sellers: ['1', '2'] };
  await runPlatformSync(platformOf([fake('steam-store', { items: [item('1'), item('2')], metrics: [], lists, state: { 'spyall.next': '3' } })]));
  const ids = () => db.prepare("SELECT id FROM steam_lists WHERE list = 'sellers' ORDER BY rank").all().map(r => r.id);
  assert.deepEqual(ids(), ['1', '2']);
  await runPlatformSync(platformOf([fake('steam-store', { items: [], metrics: [], lists: { sellers: [] } })]));
  assert.deepEqual(ids(), ['1', '2'], 'an empty chart is a failed read');
  const bad = fake('steam-store', null); bad.fetch = async () => { throw new Error('boom'); };
  const res = await runPlatformSync(platformOf([bad]));
  assert.equal(res.errors, 1);
  assert.deepEqual(ids(), ['1', '2']);
  const cur = fake('steamspy-all', null); cur.fetch = async () => { throw new Error('boom'); };
  await runPlatformSync(platformOf([cur]));
  assert.equal(db.prepare("SELECT value FROM steam_state WHERE key = 'spyall.next'").get().value, '3');
  await runPlatformSync(platformOf([fake('steam-store', { items: [item('3')], metrics: [], lists: { sellers: ['3', '1'] } })]));
  assert.deepEqual(ids(), ['3', '1']);
});

test('save: slow metrics of a sparse source are stored only when they changed; fast ones every day', async () => {
  const m = (metric, value) => ({ game_id: '1', metric, value, kind: 'exact' });
  const mk = (...ms) => fake('sparse-src', { items: [item('1')], metrics: ms }, { sparse: ['price'] });
  const count = () => db.prepare("SELECT metric, COUNT(*) AS n FROM game_metrics WHERE source = 'sparse-src'").all();
  await runPlatformSync(platformOf([mk(m('price', 5), m('ccu_peak', 1))]));
  db.exec("UPDATE game_metrics SET day = '2000-01-01' WHERE source = 'sparse-src'"); // pretend yesterday
  await runPlatformSync(platformOf([mk(m('price', 5), m('ccu_peak', 2))]));
  assert.deepEqual(db.prepare("SELECT metric, COUNT(*) AS n FROM game_metrics WHERE source = 'sparse-src' GROUP BY metric ORDER BY metric").all().map(r => ({ ...r })), [{ metric: 'ccu_peak', n: 2 }, { metric: 'price', n: 1 }]);
  db.exec("UPDATE game_metrics SET day = '2000-01-02' WHERE source = 'sparse-src' AND value = 2");
  await runPlatformSync(platformOf([mk(m('price', 6), m('ccu_peak', 2))]));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_metrics WHERE source = 'sparse-src' AND metric = 'price'").get().n, 2);
  void count;
});

test('API: tabs with counts, SQL paging/sort/filter, estimate ranking with per-source attribution, compare reference', async () => {
  db.exec('DELETE FROM steam_games; DELETE FROM steam_lists; DELETE FROM game_metrics; DELETE FROM games');
  const items = Array.from({ length: 120 }, (_, i) => item(String(100 + i), { title: i === 50 ? 'Zeta Quest' : `Game ${i}`, ccu: i, owners_est: i * 10, tags: i % 2 ? ['Indie'] : ['FPS'], review_tone: i % 3 ? 'positive' : 'mixed' }));
  const ml = [{ game_id: '107', metric: 'copies_sold', value: 5e6, kind: 'estimate' }, { game_id: '107', metric: 'copies_sold_min', value: 1e6, kind: 'band' }, { game_id: '107', metric: 'copies_sold_max', value: 9e6, kind: 'band' }, { game_id: '107', metric: 'revenue_min', value: 1, kind: 'band' }, { game_id: '107', metric: 'revenue_max', value: 3, kind: 'band' }];
  await runPlatformSync(platformOf([
    fake('steam-charts', { items, metrics: [], lists: { 'charts-played': ['110', '107', '105'] } }),
    fake('gamalytic', { items: [item('107', { copies_est: 5e6 }), item('108', { copies_est: 7e6 })], metrics: [ml[0], { game_id: '108', metric: 'copies_sold', value: 7e6, kind: 'estimate' }] }, { bulk: true }),
    fake('gamedata', { items: [item('107', { copies_est: 5e6, revenue_sales_est: 2 }), item('108')], metrics: ml.slice(1), lists: {} }),
  ]));
  const q = o => new URLSearchParams(o);
  const all = repo.listSteamTab(q({ tab: 'all' }), steam);
  assert.deepEqual([all.total, all.rows.length, all.pageSize, all.rows[0].title], [120, 50, 50, 'Game 119']);
  assert.deepEqual(all.tabs.find(t => t.id === 'charts-played'), { ...all.tabs.find(t => t.id === 'charts-played'), count: 3 });
  assert.equal(all.tabs.length, 8);
  assert.equal(repo.listSteamTab(q({ tab: 'all', page: 3 }), steam).rows.length, 20);
  const list = repo.listSteamTab(q({ tab: 'charts-played' }), steam);
  assert.deepEqual(list.rows.map(r => [r.id, r.rank]), [['110', 1], ['107', 2], ['105', 3]], 'a list keeps its own rank order');
  assert.deepEqual(repo.listSteamTab(q({ tab: 'charts-played', sort: 'ccu', dir: 'asc' }), steam).rows.map(r => r.id), ['105', '107', '110']);
  assert.deepEqual(repo.listSteamTab(q({ tab: 'all', q: 'zeta' }), steam).rows.map(r => r.title), ['Zeta Quest']);
  assert.equal(repo.listSteamTab(q({ tab: 'all', tag: 'Indie' }), steam).total, 60);
  assert.equal(repo.listSteamTab(q({ tab: 'all', tone: 'mixed' }), steam).total, 40);
  assert.ok(all.tags.includes('Indie'));
  const top = repo.listSteamTop(q({ by: 'copies' }), steam);
  assert.deepEqual(top.rows.map(r => [r.id, r.value, r.value_src]), [['108', 7e6, 'gamalytic'], ['107', 5e6, 'gamalytic']]);
  assert.deepEqual(top.rows[1].estimates.map(e => e.source), ['gamalytic', 'gamedata'], 'every source that has a figure is listed');
  assert.deepEqual(top.rows[1].estimates[1].copies, [1e6, 9e6]);
  assert.deepEqual(repo.listSteamTop(q({ by: 'revenue' }), steam).rows.map(r => [r.id, r.value_src]), [['107', 'gamedata']]);
  const ref = repo.steamRef(steam, '107');
  assert.equal(ref.extra.links.gamalytic, 'https://gamalytic.com/game/107');
  assert.ok(ref.history.some(h => h.source === 'gamedata' && h.metric === 'copies_sold_min'));
  assert.deepEqual(repo.steamRef(steam, 'nope'), { id: null });
  assert.deepEqual(steam.metricsOf({ id: '1' }), []);
  const t0 = performance.now(); steam.listItems(); const first = performance.now() - t0;
  const t1 = performance.now(); assert.equal(steam.listItems().length, 120); assert.ok(performance.now() - t1 < first + 5, 'memoized');
});

test('New & Trending: each row says why it is on the chart (cross lists, rank move, CCU / review growth, age, patch, sale)', () => {
  db.exec('DELETE FROM steam_games; DELETE FROM steam_lists; DELETE FROM game_metrics');
  const today = new Date().toLocaleDateString('en-CA');
  const back = n => new Date(Date.parse(`${today}T12:00:00`) - n * 86400000).toLocaleDateString('en-CA');
  const game = db.prepare('INSERT INTO steam_games (id, title, developer, released, ccu, discount_pct, review_summary, review_count, last_update, last_update_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  game.run('1', 'Hot', 'D', back(5), 4000, 20, 'Very Positive', 900, back(1), 'Patch 1.1');
  game.run('2', 'Fresh', 'D', back(200), 50, 0, 'Mixed', 10, null, null);
  game.run('3', 'Quiet', 'D', null, 0, 0, null, 0, null, null);
  const list = db.prepare('INSERT INTO steam_lists (list, id, rank) VALUES (?, ?, ?)');
  [['trending', '1', 1], ['trending', '2', 2], ['trending', '3', 3], ['sellers', '1', 12]].forEach(r => list.run(...r));
  const m = db.prepare("INSERT INTO game_metrics (platform, game_id, source, metric, value, kind, day) VALUES ('steam', ?, ?, ?, ?, 'exact', ?)");
  m.run('1', 'steam-store', 'rank_new_trending', 9, back(1)); m.run('1', 'steam-store', 'rank_new_trending', 1, today);
  m.run('3', 'steam-store', 'rank_new_trending', 3, back(1)); m.run('3', 'steam-store', 'rank_new_trending', 3, today);
  m.run('2', 'steam-store', 'rank_new_trending', 2, today);
  m.run('1', 'steam-charts', 'ccu_peak', 1000, back(6)); m.run('1', 'steam-charts', 'ccu_peak', 4000, today);
  m.run('1', 'steamspy', 'reviews_total', 500, back(6)); m.run('1', 'steamspy', 'reviews_total', 900, today);
  m.run('1', 'steam-charts', 'ccu_peak', 1, back(30)); // outside the window: not the base of the growth

  const page = repo.listSteamTab(new URLSearchParams({ tab: 'trending' }), steam);
  const why = Object.fromEntries(page.rows.map(r => [r.id, r.reasons.map(x => x.kind)]));
  assert.deepEqual(why, { 1: ['list', 'climb', 'ccu_up', 'reviews_up', 'acclaim', 'new', 'update', 'sale'], 2: ['entered'], 3: [] });
  const hot = page.rows[0].reasons;
  assert.deepEqual(hot.find(r => r.kind === 'list'), { kind: 'list', list: 'sellers', label: 'Top Sellers', rank: 12 });
  assert.deepEqual(hot.find(r => r.kind === 'climb'), { kind: 'climb', by: 8, since: back(1) });
  assert.deepEqual(hot.find(r => r.kind === 'ccu_up'), { kind: 'ccu_up', pct: 300, from: 1000, to: 4000, days: 6 });
  assert.equal(hot.find(r => r.kind === 'reviews_up').added, 400);
  assert.equal(hot.find(r => r.kind === 'new').days, 5);
  assert.equal(repo.listSteamTab(new URLSearchParams({ tab: 'sellers' }), steam).rows[0].reasons, undefined, 'only the trending tab carries reasons');
  assert.deepEqual(repo.trendOf('2'), { rank: 2, reasons: [{ kind: 'entered', since: back(1) }] });
  assert.equal(repo.trendOf('nope'), null);

  // the first sync of the chart: no earlier day, so nobody is a newcomer
  db.exec("DELETE FROM game_metrics WHERE metric = 'rank_new_trending' AND day <> date('now', 'localtime')");
  assert.deepEqual(repo.trendOf('2').reasons, []);
});
