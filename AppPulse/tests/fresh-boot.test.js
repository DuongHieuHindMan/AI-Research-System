// A brand-new machine: empty data dir. The server must create every table (core + modules), seed, and serve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3800 + (process.pid % 90);

test('fresh data dir: boots, lists every module, serves every module list route', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-fresh-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env: { ...process.env, APPPULSE_DATA_DIR: dir, PORT: String(PORT), HOST: '127.0.0.1', APPSTORESPY_API_KEY: '' }, stdio: 'ignore',
  });
  try {
    const base = `http://127.0.0.1:${PORT}`;
    let platforms;
    for (let i = 0; i < 100 && !platforms; i++) {
      try { platforms = await (await fetch(`${base}/api/platforms`)).json(); } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    assert.ok(platforms, 'server did not start');
    const folders = fs.readdirSync(path.join(ROOT, 'src', 'modules')).filter(d => fs.existsSync(path.join(ROOT, 'src', 'modules', d, 'index.js')));
    assert.deepEqual(platforms.map(p => p.id).sort(), folders.sort());
    for (const p of platforms) {
      const r = await fetch(`${base}/api/${p.api}`);
      assert.equal(r.status, 200, `/api/${p.api}`);
    }
    for (const p of ['/api/meta', '/api/apps']) assert.equal((await fetch(base + p)).status, 200, p);
  } finally {
    child.kill();
  }
});
