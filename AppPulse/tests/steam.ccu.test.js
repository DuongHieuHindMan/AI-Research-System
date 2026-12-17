// steam-ccu offline: candidate selection + order, 429 retry, rounds with a cursor, rank over this run, priority vs steam-charts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-steamccu-'));
process.env.APPPULSE_STEAM_CCU_MAX = '4';
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const steam = (await import('../src/modules/steam/index.js')).default;
const repo = await import('../src/modules/steam/repo.js');
const ccu = (await import('../src/modules/steam/sources/steam-ccu.js'));
migrateCore(db); steam.migrate(db);

const ins = db.prepare('INSERT INTO steam_games (id, title, developer, ccu, ccu_src, copies_est, positive, negative) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
ins.run('10', 'Hot', 'D', 500, 'steam-charts', null, null, null); // on a list
ins.run('20', 'Warm', 'D', 5, 'steamspy', null, null, null); // previous ccu > 0
ins.run('30', 'Cold A', 'D', 0, null, 1000, null, null); // copies >= 1000
ins.run('40', 'Cold B', 'D', 0, null, null, 30, 20); // reviews >= 50
ins.run('50', 'Cold C', 'D', 0, null, 5000, null, null);
ins.run('60', 'Dead', 'D', 0, null, 5, 10, 10);
ins.run('70', 'Unmeasured', 'D', 900, 'steam-charts', null, null, null); // hot, but cut by MAX in round 1
db.prepare("INSERT INTO steam_lists (list, id, rank) VALUES ('charts-played', '10', 1)").run();

const players = { 10: 777, 20: 0, 30: 1000, 50: 12, 70: 3 };
async function withFetch(fn) {
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout, calls = [];
  let first429 = true;
  globalThis.fetch = async url => {
    const id = new URL(url).searchParams.get('appid'); calls.push(id);
    if (id === '10' && first429) { first429 = false; return new Response('', { status: 429 }); }
    return new Response(JSON.stringify({ response: id in players ? { player_count: players[id], result: 1 } : { result: 42 } }), { status: 200 });
  };
  globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms > 60000 ? ms : 0, ...a);
  try { return await fn(calls); } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; }
}

test('candidates: hot by ccu desc, cold by appid after the cursor, dead apps never', () => {
  assert.deepEqual(ccu.candidates(db), { hot: ['70', '10', '20'], cold: ['30', '40', '50'] });
  assert.deepEqual(ccu.candidates(db, 30).cold, ['40', '50']);
  assert.deepEqual(ccu.candidates(db, 50).cold, ['30', '40', '50'], 'past the end = a new round');
});

test('parse: rank over the apps with players, ccu 0 stored on the item only', () => {
  const out = ccu.parse([['1', 5], ['2', 0], ['3', 50]]);
  assert.deepEqual(out.lists['charts-ccu'], ['3', '1']);
  assert.deepEqual(out.metrics.filter(m => m.metric === 'rank_ccu_live').map(m => [m.game_id, m.value]), [['3', 1], ['1', 2]]);
  assert.equal(out.items.length, 3);
});

test('sync: 429 retried, rounds with a cursor, rank list + priority over steam-charts, failed app kept', async () => {
  steam.sources = [{ ...ccu.default, label: 'ccu' }];
  const row = id => db.prepare('SELECT ccu, ccu_src FROM steam_games WHERE id = ?').get(id);
  const cursor = () => db.prepare("SELECT value FROM steam_state WHERE key = 'ccu.next'").get()?.value;
  const list = () => db.prepare("SELECT id, rank FROM steam_lists WHERE list = 'charts-ccu' ORDER BY rank").all().map(r => [r.id, r.rank]);
  await withFetch(async calls => {
    await runPlatformSync(steam);
    assert.equal(calls.filter(c => c === '10').length, 2, '429 then 200');
    assert.deepEqual(calls.filter(c => c !== '10'), ['70', '20', '30'], 'MAX 4 = 3 hot (ccu desc) + 1 cold');
    assert.equal(cursor(), '30');
    assert.deepEqual(list(), [['30', 1], ['10', 2], ['70', 3]]);
    assert.deepEqual({ ...row('10') }, { ccu: 777, ccu_src: 'steam-ccu' }, 'live beats the charts value');
    assert.deepEqual({ ...row('20') }, { ccu: 0, ccu_src: 'steam-ccu' }, 'result 1 with 0 players is stored as 0');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_metrics WHERE game_id = '20' AND metric LIKE '%ccu_live'").get().n, 0, 'no metric for ccu 0');
    assert.equal(repo.listSteamTab(new URLSearchParams({ tab: 'charts-ccu' }), steam).tabs.find(t => t.id === 'charts-ccu').count, 3);
    calls.length = 0; await runPlatformSync(steam);
    assert.equal(calls.at(-1), '40'); assert.equal(cursor(), '40'); assert.equal(row('40').ccu, 0, 'unreadable app (result 42) is not stored');
    calls.length = 0; await runPlatformSync(steam);
    assert.equal(calls.at(-1), '50'); assert.equal(cursor(), '0', 'round done');
    assert.deepEqual(list().map(r => r[0]), ['30', '10', '50', '70']);
  });
});
