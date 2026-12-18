// Characterization test: every read-only GET endpoint must return the same JSON as before the refactor.
// Runs the real server on a throwaway copy of tests/fixtures/apppulse.db (never the live DB).
// First run, or `UPDATE_SNAPSHOTS=1 node --test`, writes tests/__snapshots__/api.json.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'apppulse.db');
const SNAP = path.join(ROOT, 'tests', '__snapshots__', 'api.json');
const PORT = 3900 + (process.pid % 90);

// Detail ids are read from the list endpoints so the test follows the fixture, not hardcoded ids.
const LISTS = [
  '/api/me', '/api/meta',
  '/api/apps', '/api/apps?store=gp', '/api/apps?store=ios', '/api/apps?kind=app', '/api/apps?sort=downloads&dir=asc&page=2&page_size=20',
  '/api/apps?q=puzzle',
  '/api/signals', '/api/waves', '/api/linked',
  '/api/minigames', '/api/minigames?platform=dy', '/api/steam', '/api/webgames', '/api/console', '/api/console?platform=ps', '/api/trends',
  '/api/settings/sync', '/api/sync/history', '/api/pair-check',
];

let child;
let dir;
const base = `http://127.0.0.1:${PORT}`;
const get = async p => {
  const r = await fetch(base + p);
  return { status: r.status, body: await r.json() };
};
// Keys that change with wall-clock time or per-run randomness, not with the refactor.
// latestDay / countryDays echo the fixture's sync day against the wall clock (the fixture is dated 2026-12-15): not a refactor signal.
const VOLATILE = new Set(['clientId', 'now', 'generatedAt', 'syncState', 'running', 'shareToken', 'token', 'day', 'today', 'latestDay', 'countryDays']);
const clean = v => {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.has(k)).map(([k, x]) => [k, clean(x)]));
  return v;
};

before(async () => {
  assert.ok(fs.existsSync(FIXTURE), `missing ${FIXTURE}: run \`node tests/make-fixture.js\` first`);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-test-'));
  fs.copyFileSync(FIXTURE, path.join(dir, 'apppulse.db'));
  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    // no AppstoreSpy key: the server never calls the paid API from a test, whatever .env holds;
    // the fixture's owner is user1, and owners follow OWNER_EMAIL at start, so the test names it instead of reading .env
    env: { ...process.env, APPPULSE_DATA_DIR: dir, PORT: String(PORT), HOST: '127.0.0.1', APPSTORESPY_API_KEY: '', OWNER_EMAIL: 'user1@example.test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { await fetch(base + '/api/me'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('server did not start:\n' + log);
});

after(() => {
  child?.kill();
  // node:sqlite holds the file briefly on Windows; best-effort cleanup.
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('GET endpoints match snapshot', async () => {
  const out = {};
  for (const p of LISTS) out[p] = clean(await get(p));

  const first = (p, pick) => (out[p].body.rows ?? out[p].body.games ?? out[p].body.items ?? out[p].body)?.[0] && pick((out[p].body.rows ?? out[p].body.games ?? out[p].body.items ?? out[p].body)[0]);
  const details = [
    first('/api/apps?store=gp', a => `/api/apps/gp/${encodeURIComponent(a.id)}`),
    first('/api/apps?store=ios', a => `/api/apps/ios/${encodeURIComponent(a.id)}`),
    first('/api/minigames', g => `/api/minigames/${g.platform}/${encodeURIComponent(g.id)}`),
    first('/api/webgames', g => `/api/webgames/${encodeURIComponent(g.id)}`),
    first('/api/console', g => `/api/console/${g.platform}/${encodeURIComponent(g.id)}`),
    '/api/steam/does-not-exist', '/api/webgames/does-not-exist', '/api/nope',
  ].filter(Boolean);
  for (const p of details) out[p] = clean(await get(p));

  for (const p of [...LISTS, ...details]) assert.ok(out[p].status < 500, `${p} -> ${out[p].status}`);

  if (process.env.UPDATE_SNAPSHOTS || !fs.existsSync(SNAP)) {
    fs.mkdirSync(path.dirname(SNAP), { recursive: true });
    fs.writeFileSync(SNAP, JSON.stringify(out, null, 1));
    return;
  }
  const want = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  for (const p of Object.keys(want)) assert.deepEqual(out[p], clean(want[p]), `response changed: ${p}`);
});
