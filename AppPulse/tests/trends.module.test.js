// save() must keep the rows of a source that failed or came back empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-trends-'));
const { db } = await import('../src/db.js');
const { default: trends } = await import('../src/modules/trends/index.js');
trends.migrate(db);

const gg = { id: 'gt:US:1:x', source: 'google_trends', geo: 'US', keyword: 'x', traffic: '1K+', traffic_num: 1000, is_gaming: 1, rank: 1, picture: '', news_title: '', news_url: '', news_source: '', published_at: '' };
const vid = { id: 'v1', title: 'T', channel: 'C', category: 'K', views_text: '', views_num: 5, published_text: '', duration: '', thumbnail: '', url: '' };
const res = (id, items, error = null) => ({ source: { id, label: id }, items, metrics: [], raw: error ? null : { items, report: [{ source: id, count: items.length, error: null }] }, error });
const n = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

test('failed or empty source keeps its table', () => {
  trends.sync.save([res('google-trends', [gg]), res('youtube', [vid])]);
  assert.deepEqual([n('google_trends'), n('youtube_videos')], [1, 1]);
  const out = trends.sync.save([res('google-trends', [], 'boom'), res('youtube', [])]);
  assert.deepEqual([n('google_trends'), n('youtube_videos')], [1, 1]);
  assert.equal(out.errors, 1);
});
