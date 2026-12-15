// save() must keep stored rows when the source failed or returned nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-steam-'));
const { db } = await import('../src/db.js');
const steam = (await import('../src/modules/steam/index.js')).default;
steam.migrate(db);

const src = { id: 'steam-top', label: 'S' };
const game = { id: '1', title: 'A', developer: 'D', list_type: 'top', capsule: '', hero: '', released: null, price: 0, review_summary: '', review_tone: 'mixed', review_count: 1, tags: [], ccu: 5, owners_est: 1, revenue_est: 1, ranks: [], screenshots: [], description: '' };
const n = () => db.prepare('SELECT COUNT(*) AS n FROM steam_games').get().n;

test('steam save keeps rows of a failed or empty source', () => {
  const ok = steam.sync.save([{ source: src, items: [game], error: null }]);
  assert.equal(n(), 1);
  assert.deepEqual(ok.result, { day: ok.result.day, countries: ['us'], lists: 4, charts: 2, apps: 1, errors: [] });
  const bad = steam.sync.save([{ source: src, items: [], error: 'boom' }]);
  assert.equal(n(), 1);
  assert.deepEqual(bad.result.errors, ['boom']);
  steam.sync.save([{ source: src, items: [], error: null }]);
  assert.equal(n(), 1);
});
