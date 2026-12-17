// Unit tests for the platform core: isolation of failing sources, generic storage, and "core names no platform".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Must be set before db.js is imported: every test here runs on an empty throwaway DB.
process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-core-'));
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const { listGeneric, detailGeneric } = await import('../src/core/generic.js');
migrateCore(db);

test('core files name no platform (G3)', () => {
  const ids = fs.readdirSync(path.join(ROOT, 'src', 'modules'));
  const words = [...ids, 'steam', 'minigame', 'webgame', 'wechat', 'douyin', 'playstation', 'nintendo', 'xbox', 'roblox', 'google_trends', 'youtube'];
  const re = new RegExp(`\\b(${words.join('|')})\\b`, 'i');
  for (const f of fs.readdirSync(path.join(ROOT, 'src', 'core'))) {
    // Comments may explain history; code may not branch on a platform.
    const code = fs.readFileSync(path.join(ROOT, 'src', 'core', f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const hit = code.match(re);
    assert.equal(hit, null, `src/core/${f} mentions "${hit?.[0]}"`);
  }
});

test('a failing source is isolated: save() sees its error, others still deliver (G4)', async () => {
  let seen;
  const p = {
    id: 'fake', label: 'Fake',
    sources: [
      { id: 'good', label: 'Good', fetch: async () => [{ id: 'a', title: 'A' }] },
      { id: 'bad', label: 'Bad', fetch: async () => { throw new Error('boom'); } },
      { id: 'slow', label: 'Slow', timeoutMs: 50, fetch: () => new Promise(r => setTimeout(() => r([]), 1000)) },
    ],
    sync: { save(results) { seen = results; return {}; } },
  };
  const out = await runPlatformSync(p);
  assert.equal(out.errors, 2);
  assert.deepEqual(seen.map(r => [r.source.id, r.items.length, Boolean(r.error)]), [['good', 1, false], ['bad', 0, true], ['slow', 0, true]]);
  assert.match(seen[2].error, /Slow/);
  const runs = db.prepare("SELECT source, ok, count FROM source_runs WHERE platform = 'fake' ORDER BY source").all();
  assert.deepEqual(runs.map(r => ({ ...r })), [{ source: 'bad', ok: 0, count: 0 }, { source: 'good', ok: 1, count: 1 }, { source: 'slow', ok: 0, count: 0 }]);
});

test('generic platform: games + metrics stored, listed, merged across sources', async () => {
  const p = {
    id: 'gen', label: 'Gen', api: 'gen', columns: [{ metric: 'ccu', label: 'CCU' }],
    sources: [
      { id: 's1', fetch: async () => ({ items: [{ id: '1', title: 'One', developer: 'Dev' }, { id: '2', title: 'Two' }], metrics: [{ game_id: '1', metric: 'ccu', value: 50 }, { game_id: '2', metric: 'ccu', value: 900 }] }) },
      { id: 's2', fetch: async () => ({ items: [{ id: '1', title: 'One', genre: 'RPG' }], metrics: [{ game_id: '1', metric: 'revenue_month', value: 10, kind: 'estimate' }] }) },
    ],
  };
  await runPlatformSync(p);
  const list = listGeneric(p, new URLSearchParams());
  assert.equal(list.total, 2);
  assert.deepEqual(list.rows.map(r => r.id), ['2', '1'], 'default sort = first column, desc');
  const one = list.rows[1];
  assert.equal(one.developer, 'Dev', 'a later source without developer must not blank it');
  assert.equal(one.genre, 'RPG');
  assert.equal(one.metrics.revenue_month.kind, 'estimate');
  assert.equal(detailGeneric(p, '1').history.length, 2);
  assert.equal(detailGeneric(p, 'nope'), null);
});

test('generic platform: one metric from several sources -> newest day, then kind, then sourcePriority; extra merged', async () => {
  const one = (extra, metrics) => async () => ({ items: [{ id: '1', title: 'One', extra }], metrics: metrics.map(([metric, value, kind]) => ({ game_id: '1', metric, value, kind })) });
  const p = {
    id: 'pri', label: 'Pri', api: 'pri', sourcePriority: ['b', 'a'],
    sources: [
      { id: 'a', fetch: one({ links: { a: 'https://a.test/1' } }, [['ccu', 10], ['rev', 5, 'estimate'], ['pay_min', 1, 'band'], ['pay_max', 9, 'band']]) },
      { id: 'b', fetch: one({ links: { b: 'https://b.test/1' }, note: 'kept' }, [['ccu', 20], ['rev', 7, 'exact']]) },
      { id: 'c', fetch: async () => ({ items: [{ id: '2', title: 'Two' }], metrics: [{ game_id: '1', metric: 'ccu', value: 30 }, { game_id: '2', metric: 'pay_max', value: 100, kind: 'band' }] }) },
    ],
  };
  await runPlatformSync(p);
  // an older exact value from the preferred source must lose to today's estimate
  db.prepare("INSERT INTO game_metrics (platform, game_id, source, metric, value, kind, day) VALUES ('pri', '1', 'b', 'old', 1, 'exact', '2000-01-01'), ('pri', '1', 'a', 'old', 2, 'estimate', '2000-01-02')").run();
  const g = detailGeneric(p, '1');
  assert.equal(g.metrics.ccu.source, 'b', 'sourcePriority order, unlisted sources last');
  assert.equal(g.metrics.rev.source, 'b', 'exact beats estimate');
  assert.equal(g.metrics.old.source, 'a', 'newest day first');
  assert.deepEqual(g.extra, { links: { a: 'https://a.test/1', b: 'https://b.test/1' }, note: 'kept' }, 'each source keeps its own link');
  assert.deepEqual(listGeneric(p, new URLSearchParams('sort=pay')).rows.map(r => r.id), ['2', '1'], 'a band column sorts by its upper end');
});

test('web: a failed portal keeps its previous rows', async () => {
  const web = (await import('../src/modules/web/index.js')).default;
  web.migrate(db);
  const row = (source, id) => ({ id, source, title: id, tags: [], screenshots: [], rank: 1 });
  const src = id => ({ id, label: id });
  web.sync.save([{ source: src('itch'), items: [row('itch', 'itch:old')], error: null }, { source: src('freetogame'), items: [row('freetogame', 'ftg:old')], error: null }]);
  web.sync.save([{ source: src('itch'), items: [], error: 'HTTP 503' }, { source: src('freetogame'), items: [row('freetogame', 'ftg:new')], error: null }]);
  const ids = db.prepare('SELECT id FROM web_games ORDER BY id').all().map(r => r.id);
  assert.deepEqual(ids, ['ftg:new', 'itch:old']);
});
