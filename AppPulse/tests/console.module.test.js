// Console module: save() must keep the rows of a sub-platform whose source failed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-console-'));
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
});
