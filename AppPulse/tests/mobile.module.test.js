// Mobile module: estimate providers are one file each, and the app-level sync drives the module through hooks only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-mobile-'));
process.env.APPSTORESPY_API_KEY = ''; // set before .env is read: the tests never run on the real key
const { db, getSetting, setSetting } = await import('../src/db.js');
const { loadPlatforms, platform, platforms } = await import('../src/core/registry.js');
await loadPlatforms();
const { loadProviders, provider, providers, saveEstimate } = await import('../src/modules/mobile/estimates.js');
const { estimateAndSave, importRealApp } = await import('../src/modules/mobile/sync.js');
const { runRealSync } = await import('../src/sync.js');

// No network in this file: every store and provider request fails fast.
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' });
after(() => { globalThis.fetch = realFetch; });

const metrics = where => db.prepare(`SELECT game_id, source, metric, value, kind FROM game_metrics WHERE platform = 'mobile' AND ${where} ORDER BY metric`).all().map(r => ({ ...r }));

test('mobile is a registered platform the free-source runner skips', () => {
  const mobile = platform('mobile');
  assert.equal(mobile.free, false);
  assert.equal(mobile.sources.length, 0);
  assert.equal(typeof mobile.sync.run, 'function');
  assert.equal(typeof mobile.afterSync, 'function');
  assert.deepEqual(providers().map(p => p.id), ['sensortower', 'appstorespy', 'app-ads', 'appmagic', 'apple-ads'], 'built-in providers come from scanning ./estimates');
});

test('a new provider file is picked up and its numbers land in game_metrics', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-estimates-'));
  fs.writeFileSync(path.join(dir, 'fakefigures.mjs'), `export default {
    id: 'fakefigures', label: 'Fake Figures', mode: 'batch', order: 5,
    async fetch(apps) { return new Map(apps.map(a => [a.store + ':' + a.id, { dl: 1234, rev: 99, note: 'x' }])); },
    apply(a, d) { a.downloads_month = d.dl; a.revenue_month = d.rev; },
    metrics: d => ({ downloads_month: d.dl, revenue_month: d.rev, skipped: null }),
  };`);
  await loadProviders(dir);
  assert.deepEqual(providers('batch', 'both').map(p => p.id), ['fakefigures', 'sensortower', 'appstorespy', 'app-ads']);

  await estimateAndSave([{ store: 'gp', id: 'com.test.game', kind: 'game', title: 'Test Game', developer: 'Dev' }]);

  assert.deepEqual(metrics("game_id = 'gp:com.test.game'"), [
    { game_id: 'gp:com.test.game', source: 'fakefigures', metric: 'downloads_month', value: 1234, kind: 'estimate' },
    { game_id: 'gp:com.test.game', source: 'fakefigures', metric: 'revenue_month', value: 99, kind: 'estimate' },
  ]);
  const row = db.prepare("SELECT downloads_month, revenue_month, sensortower_json FROM apps WHERE store = 'gp' AND id = 'com.test.game'").get();
  assert.deepEqual({ ...row }, { downloads_month: 1234, revenue_month: 99, sensortower_json: null }, 'apply() feeds the columns the lists read');
});

test('a provider without apply() writes its legacy columns after the row exists; a throwing provider is skipped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-estimates-'));
  fs.writeFileSync(path.join(dir, 'adsfake.mjs'), `export default {
    id: 'adsfake', mode: 'batch', order: 6, kind: 'exact',
    async fetch(apps) { return new Map(apps.map(a => [a.store + ':' + a.id, { pubs: ['pub-1'] }])); },
    columns: d => ({ admob_json: JSON.stringify(d) }),
    metrics: d => ({ admob_pubs: d.pubs.length }),
  };`);
  fs.writeFileSync(path.join(dir, 'boom.mjs'), `export default { id: 'boom', mode: 'batch', order: 7, async fetch() { throw new Error('boom'); } };`);
  await loadProviders(dir);
  const seen = [];
  await estimateAndSave([{ store: 'ios', id: '42', title: 'Other Game', developer: 'Dev' }], { after: (prov, found, error) => seen.push([prov.id, found.size, error?.message ?? null]) });
  assert.deepEqual(seen.filter(s => ['adsfake', 'boom'].includes(s[0])), [['adsfake', 1, null], ['boom', 0, 'boom']]);
  assert.equal(db.prepare("SELECT admob_json FROM apps WHERE store = 'ios' AND id = '42'").get().admob_json, '{"pubs":["pub-1"]}');
  assert.deepEqual(metrics("source = 'adsfake'"), [{ game_id: 'ios:42', source: 'adsfake', metric: 'admob_pubs', value: 1, kind: 'exact' }]);
});

test('on demand: columns() updates only what the provider knows, numbers go to game_metrics', () => {
  const app = { store: 'gp', id: 'com.test.game' };
  saveEstimate(provider('sensortower'), app, { revenue: 5, downloads: null });
  const row = db.prepare("SELECT downloads_month, revenue_month, sensortower_json FROM apps WHERE store = 'gp' AND id = 'com.test.game'").get();
  assert.deepEqual({ ...row }, { downloads_month: 1234, revenue_month: 5, sensortower_json: '{"revenue":5,"downloads":null}' });
  assert.deepEqual(metrics("source = 'sensortower'"), [{ game_id: 'gp:com.test.game', source: 'sensortower', metric: 'revenue_month', value: 5, kind: 'estimate' }]);
  assert.throws(() => saveEstimate({ id: 'bad', columns: () => ({ 'title = title; --': 1 }) }, app, {}), /no column/);
});

test('runRealSync drives the module through sync.run + afterSync and keeps the sync_runs format', async () => {
  // Only the custom-run platform syncs here; the source-runner platforms are switched off by id.
  setSetting('sync', Object.fromEntries(platforms().filter(p => !p.sync?.run).map(p => [p.id, false])));
  const free = platforms().filter(p => p.free !== false && p.sources.length).map(p => p.id);
  db.prepare("INSERT INTO apps (store, id, title, developer, icon) VALUES ('gp', 'mock.one', 'Mock', 'Dev', '/icon/local/mock.svg')").run();
  // a fresh hit, for the rebuild that afterSync runs to flag
  db.prepare("UPDATE apps SET released = date('now'), downloads_month = 600000 WHERE store = 'gp' AND id = 'com.test.game'").run();
  const st = await runRealSync({ countries: ['us'], limitPerChart: 5, clearMock: true });
  assert.equal(st.error, null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM apps WHERE id = 'mock.one'").get().n, 0, 'clearMock hook removed the demo row');
  assert.equal(st.running, false);
  // charts, details, every sync-time provider that is on (AppstoreSpy is off without a key), the rebuild
  assert.equal(st.steps, 2 + (providers('batch', 'both').length - 1) + 1);
  assert.equal(st.log.length, st.steps, 'one log line per step');
  assert.equal(st.errors, 6 + 1, '6 chart requests + the throwing test provider');

  const run = db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').get();
  const options = JSON.parse(run.options_json);
  assert.deepEqual({ source: options.source, kinds: options.kinds, stores: options.stores, countries: options.countries, depth: options.depth },
    { source: 'public', kinds: ['game', 'app'], stores: ['gp', 'ios'], countries: ['us'], depth: 5 });
  for (const id of free) assert.equal(options[id], false, `options.${id}: one boolean per free platform`);
  assert.equal('mobile' in options, false);
  const result = JSON.parse(run.result_json);
  assert.deepEqual(Object.keys(result), ['charts', 'details', 'spy']);
  assert.equal(result.charts.length, 6);
  assert.ok(result.charts.every(c => c.failed === 1 && c.ok === 0));
  assert.deepEqual(result.spy, [{ store: 'gp', task: 'metrics', apps: 0, asked: 0 }, { store: 'ios', task: 'metrics', apps: 0, asked: 0 }]);
  // afterSync ran: the rebuild flagged the fresh hit.
  assert.equal(db.prepare("SELECT signal_kind FROM apps WHERE store = 'gp' AND id = 'com.test.game'").get().signal_kind, 'launch');
});

// AppstoreSpy with a key, against a stubbed API: nothing here leaves the process.
test('AppstoreSpy: figures, catalogue, 12-month charts and credits in a sync; one paid lookup on import', async () => {
  const spy = provider('appstorespy');
  assert.equal(spy.enabled({ options: {} }), false, 'off without a key');
  process.env.APPSTORESPY_API_KEY = 'test-key';
  assert.equal(spy.enabled({ options: {} }), true);
  assert.equal(spy.enabled({ options: { source: 'orb' } }), false, 'off when the sync runs on the other paid source');
  assert.equal(platform('mobile').sync.steps({}) - platform('mobile').sync.steps({ source: 'orb' }), 3, 'its figures, its catalogue, its charts');

  const game = {
    id: 'com.spy.game', name: 'Spy Game', developer_name: 'Spy Dev', category: 'GAME_PUZZLE', category_type: 'GAME',
    release_date: new Date().toISOString().slice(0, 10), revenue_month: 50000, revenue_lifetime: 900000,
    downloads_month: 600000, downloads_daily: 20000, downloads_exact: 5000000,
  };
  let credits = 1000;
  const calls = [];
  const stub = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'api.appstorespy.com') return stub();
    assert.equal(init.headers['API-KEY'], 'test-key');
    const body = init.body ? JSON.parse(init.body) : {};
    calls.push(`${init.method} ${u.pathname}`);
    let data = [];
    let cost = 1;
    if (u.pathname === '/v1/play/info/countries') cost = 0;
    else if (u.pathname === '/v1/play/apps/query') data = { data: body.filter.category_type === 'GAME' && body.sort === '-revenue_month' && !body.filter.release_date ? [game] : [] };
    else if (u.pathname === '/v1/play/estimates' && u.searchParams.get('id') === game.id) data = [{ month: '2026-10-01', downloads: 500000, revenue: 40000 }];
    else if (u.pathname === `/v1/play/apps/${game.id}/installs_daily`) data = [{ date: '2026-11-01', ipd: 20000 }];
    else if (u.pathname === '/v1/ios/apps/42') data = { id: '42', name: 'Other Game', developer_name: 'Dev', category_type: 'GAME', revenue_month: 777, downloads_month: 8888, rating_avg: 4.44 };
    else if (u.pathname === '/v1/ios/apps/query') data = { data: [] };
    credits -= cost;
    return new Response(JSON.stringify(data), { status: 200, headers: { 'x-cost': String(cost), 'x-remaining-credits': String(credits) } });
  };

  // A sync buys 12-month charts only when the sync settings turn them on (they are bought from "Xem biểu đồ" otherwise).
  setSetting('sync', { ...getSetting('sync', {}), charts: true });
  try {
    const st = await runRealSync({ countries: ['us'], limitPerChart: 5 });
    assert.equal(st.error, null);
    assert.equal(st.log.length, st.steps, 'one log line per step');
    assert.deepEqual(st.log.map(l => l.phase).filter(p => p.includes('AppstoreSpy')),
      ['Lấy doanh thu/lượt tải (AppstoreSpy)', 'Mở rộng danh mục game & app từ AppstoreSpy', 'Lấy biểu đồ 12 tháng (AppstoreSpy)']);

    const row = db.prepare("SELECT * FROM apps WHERE store = 'gp' AND id = 'com.spy.game'").get();
    assert.deepEqual({ title: row.title, kind: row.kind, revenue_month: row.revenue_month, revenue_lifetime: row.revenue_lifetime, downloads_month: row.downloads_month, downloads_daily: row.downloads_daily, signal_kind: row.signal_kind },
      { title: 'Spy Game', kind: 'game', revenue_month: 50000, revenue_lifetime: 900000, downloads_month: 600000, downloads_daily: 20000, signal_kind: 'launch' }, 'a catalogue game is tracked and scored');
    assert.equal(JSON.parse(row.spy_json).downloads_exact, 5000000);
    const monthly = JSON.parse(row.monthly_json);
    assert.deepEqual([monthly.months, monthly.daily], [[{ month: '2026-10', downloads: 500000, revenue: 40000 }], [{ date: '2026-11-01', ipd: 20000 }]]);
    assert.deepEqual(metrics("game_id = 'gp:com.spy.game' AND source = 'appstorespy'").map(m => [m.metric, m.value, m.kind]), [
      ['downloads_daily', 20000, 'estimate'], ['downloads_exact', 5000000, 'estimate'], ['downloads_month', 600000, 'estimate'],
      ['revenue_lifetime', 900000, 'estimate'], ['revenue_month', 50000, 'estimate'],
    ]);

    const run = db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').get();
    assert.equal(JSON.parse(run.options_json).source, 'spy');
    const result = JSON.parse(run.result_json);
    assert.deepEqual(result.spy.filter(l => l.task !== 'monthly'), [
      { store: 'gp', task: 'metrics', apps: 0, asked: 0 }, { store: 'ios', task: 'metrics', apps: 0, asked: 0 },
      { store: 'gp', task: 'catalogue', apps: 1, asked: 1 }, { store: 'ios', task: 'catalogue', apps: 0, asked: 0 },
    ]);
    assert.ok(result.spy.some(l => l.task === 'monthly' && l.store === 'gp' && l.apps >= 1));
    assert.deepEqual(result.credits, { before: 1000, after: credits });
    assert.equal(1000 - credits, calls.filter(c => !c.endsWith('/info/countries')).length, 'every paid call is metered');
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM credit_log WHERE source = 'sync:catalogue' AND change = -1").get().n >= 12);

    // Import: the store lookup fails in this file, so only the provider's single-app path is checked.
    calls.length = 0;
    const found = await spy.fetch([{ store: 'ios', id: '42' }], undefined, { country: 'us', source: 'import', admin: 'admin@example.test' });
    assert.deepEqual(calls, ['GET /v1/ios/apps/42']);
    const app = { store: 'ios', id: '42' };
    spy.apply(app, found.get('ios:42'));
    assert.deepEqual([app.revenue_month, app.downloads_month, app.appstorespy.score, app.spy.revenue_month], [777, 8888, 4.4, 777]);
    assert.equal(db.prepare("SELECT admin FROM credit_log WHERE source = 'import' ORDER BY id DESC LIMIT 1").get().admin, 'admin@example.test');
    await assert.rejects(importRealApp('ios', '42'), /App Store/, 'no store detail, no row, no credit spent');
    assert.deepEqual(calls, ['GET /v1/ios/apps/42']);
  } finally {
    globalThis.fetch = stub;
    process.env.APPSTORESPY_API_KEY = '';
  }
});

test('App Store genres read as Google Play keys; old GAMES_ rows are rewritten once', async () => {
  const { normalizeCategory } = await import('../src/modules/mobile/lib/appstorespy.js');
  assert.deepEqual(normalizeCategory('ios', 'GAMES_PUZZLE', 'GAME'), { kind: 'game', genre: 'Puzzle', categories: ['GAME_PUZZLE'] });
  assert.deepEqual(normalizeCategory('ios', 'GAMES_ROLE_PLAYING', 'GAME'), { kind: 'game', genre: 'Role Playing', categories: ['GAME_ROLE_PLAYING'] });
  assert.deepEqual(normalizeCategory('ios', 'GAMES_FAMILY', 'GAME'), { kind: 'game', genre: 'Family', categories: ['GAME_CASUAL'] }, 'Family counts as Casual');
  assert.deepEqual(normalizeCategory('gp', 'GAME_CASUAL', 'GAME'), { kind: 'game', genre: 'Casual', categories: ['GAME_CASUAL'] });

  const ins = db.prepare("INSERT INTO apps (store, id, kind, title, developer, genre, categories_json) VALUES (?, ?, 'game', 't', 'd', ?, ?)");
  ins.run('ios', 'fix-1', 'GAMES PUZZLE', '["GAMES PUZZLE"]');
  ins.run('ios', 'fix-2', 'GAMES FAMILY', '["GAMES FAMILY"]');
  ins.run('gp', 'fix-3', 'Puzzle', '["GAME_PUZZLE"]');
  db.prepare("DELETE FROM settings WHERE key = 'mobile_ios_genres_fixed'").run();
  platform('mobile').migrate(db);
  const row = id => ({ ...db.prepare('SELECT genre, categories_json FROM apps WHERE id = ?').get(id) });
  assert.deepEqual(row('fix-1'), { genre: 'Puzzle', categories_json: '["GAME_PUZZLE"]' });
  assert.deepEqual(row('fix-2'), { genre: 'Family', categories_json: '["GAME_CASUAL"]' });
  assert.deepEqual(row('fix-3'), { genre: 'Puzzle', categories_json: '["GAME_PUZZLE"]' });
  // Done once: a row written in the old form afterwards is left to the next sync.
  ins.run('ios', 'fix-4', 'GAMES WORD', '["GAMES WORD"]');
  platform('mobile').migrate(db);
  assert.equal(row('fix-4').genre, 'GAMES WORD');
  db.prepare("DELETE FROM apps WHERE id LIKE 'fix-%'").run();
});
