// Mini-game module: save() must keep existing rows when sources fail, and merge Gravity + MomoRank rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-mini-'));
const { db } = await import('../src/db.js');
const { loadPlatforms, platform } = await import('../src/core/registry.js');
await loadPlatforms();
const mini = platform('mini');

test('failed sources leave minigames untouched and report errors', async () => {
  db.prepare("INSERT INTO minigames (platform, id, name, first_seen) VALUES ('wx', 'old1', '旧游戏', '2026-01-01')").run();
  const bad = id => ({ source: { id }, items: [], metrics: [], raw: null, error: 'boom', ms: 1 });
  const out = await mini.sync.save([bad('gravity'), bad('momorank')]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minigames').get().n, 1);
  assert.equal(out.count, 0);
  assert.ok(out.report.length > 0 && out.report.every(r => r.error === 'boom' && r.source === 'gravity'));
});

test('MomoRank row joins the Gravity game of the same name and only fills the missing list', async () => {
  const g = { src: 'gravity', platform: 'wx', list: 'bestseller', id: 'g1', name: 'Foo', publisher: 'P', genre: null, description: null, icon: 'i', rank: 3, change: 6, fresh: false };
  const m = { src: 'momorank', platform: 'wx', list: 'bestseller', id: 'm1', name: 'Foo', publisher: null, description: null, category: '休闲', icon: '', rank: 9, change: 0, fresh: true };
  const m2 = { ...m, list: 'popular', rank: 4 };
  const res = (id, items, report) => ({ source: { id }, items, metrics: [], raw: { report }, error: null, ms: 1 });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => '' }); // enrichment finds nothing
  try {
    await mini.sync.save([res('gravity', [g], [{ platform: 'wx', list: 'bestseller', rows: 1, error: null }]), res('momorank', [m, m2], [])]);
  } finally {
    globalThis.fetch = realFetch;
  }
  const row = db.prepare("SELECT * FROM minigames WHERE name = 'Foo'").get();
  assert.equal(row.id, 'g1');
  assert.equal(row.genre, '休闲');
  assert.equal(row.fresh, 1);
  assert.equal(row.rising, 1);
  const lists = JSON.parse(row.lists_json);
  assert.equal(lists.bestseller.rank, 3);
  assert.equal(lists.popular.rank, 4);
  assert.equal(lists.most_played.rank, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minigames WHERE name = ?').get('旧游戏').n, 1);
});
