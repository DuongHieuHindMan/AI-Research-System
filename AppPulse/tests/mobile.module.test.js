// Mobile module: estimate providers are one file each, and the app-level sync drives the module through hooks only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-mobile-'));
const { db, setSetting } = await import('../src/db.js');
const { loadPlatforms, platform, platforms } = await import('../src/core/registry.js');
await loadPlatforms();
const { loadProviders, provider, providers, saveEstimate } = await import('../src/modules/mobile/estimates.js');
const { estimateAndSave } = await import('../src/modules/mobile/sync.js');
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
  assert.deepEqual(providers().map(p => p.id), ['sensortower', 'app-ads', 'appmagic', 'apple-ads'], 'built-in providers come from scanning ./estimates');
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
  assert.deepEqual(providers('batch', 'both').map(p => p.id), ['fakefigures', 'sensortower', 'app-ads']);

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
  const st = await runRealSync({ countries: ['us'], limitPerChart: 5, clearMock: true });
  assert.equal(st.error, null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM apps WHERE id = 'mock.one'").get().n, 0, 'clearMock hook removed the demo row');
  assert.equal(st.running, false);
  assert.equal(st.steps, 2 + providers('batch', 'both').length + 1);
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
  // afterSync ran: the two rows written above were scored (signal_fresh is only reset by the rebuild).
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM apps WHERE signal_fresh = 0').get().n, 2);
});
