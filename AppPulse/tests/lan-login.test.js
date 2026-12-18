// LAN sign-in: a regular user or an admin signs in with the Gmail alone; an Owner account (OWNER_EMAIL or ticked
// by hand in Admin Tools) needs the internal passcode too. Runs the real server on an empty throwaway data dir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3700 + (process.pid % 90);
const base = `http://127.0.0.1:${PORT}`;
const base2 = `http://127.0.0.1:${PORT + 100}`;

async function post(p, body, cookie, at = base) {
  const res = await fetch(at + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const lan = (email, passcode, at = base) => post('/api/auth/lan', passcode == null ? { email } : { email, passcode }, null, at);

test('LAN sign-in asks the passcode of Owner accounts only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-lan-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    // REQUIRE_AUTH_LOCAL: a request from this machine is treated like a LAN one, so the roles are the real ones.
    env: { ...process.env, APPPULSE_DATA_DIR: dir, PORT: String(PORT), HOST: '127.0.0.1', APPSTORESPY_API_KEY: '', REQUIRE_AUTH_LOCAL: '1', OWNER_EMAIL: 'boss@x.test', LAN_PASSCODE: '2468' },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 100; i++) {
      try { await fetch(`${base}/api/me`); break; } catch { await new Promise(r => setTimeout(r, 100)); }
    }

    // OWNER_EMAIL: no passcode, then a wrong one, both refused with needPasscode; the right one signs in as owner.
    let r = await lan('boss@x.test');
    assert.equal(r.status, 401);
    assert.equal(r.body.needPasscode, true);
    r = await lan('boss@x.test', '0000');
    assert.equal(r.status, 401);
    assert.equal(r.body.needPasscode, true);
    r = await lan('BOSS@x.test', '2468');
    assert.equal(r.status, 200);
    assert.equal(r.body.role, 'owner');
    const boss = r.cookie;

    // A regular user, and an admin, with the Gmail alone.
    r = await lan('viewer@x.test');
    assert.equal(r.status, 200);
    assert.equal(r.body.needPasscode, undefined);
    for (const email of ['adm@x.test', 'hand@x.test']) await post('/api/users/add', { email }, boss);
    await post('/api/users/admin', { email: 'adm@x.test', admin: true }, boss);
    r = await lan('adm@x.test');
    assert.equal(r.status, 200);
    assert.equal(r.body.role, 'admin');

    // Ticked Owner by hand: from then on the passcode is asked; taken back, it is not.
    await post('/api/users/owner', { email: 'hand@x.test', owner: true }, boss);
    r = await lan('hand@x.test');
    assert.equal(r.status, 401);
    assert.equal(r.body.needPasscode, true);
    r = await lan('hand@x.test', '2468');
    assert.equal(r.body.role, 'owner');
    await post('/api/users/owner', { email: 'hand@x.test', owner: false }, boss);
    r = await lan('hand@x.test');
    assert.equal(r.status, 200);
    assert.equal(r.body.role, 'admin');
  } finally {
    child.kill();
  }
});

test('with no LAN_PASSCODE an Owner cannot sign in over the LAN; others still can', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-lan-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, APPPULSE_DATA_DIR: dir, PORT: String(PORT + 100), HOST: '127.0.0.1', APPSTORESPY_API_KEY: '', REQUIRE_AUTH_LOCAL: '1', OWNER_EMAIL: 'boss@x.test', LAN_PASSCODE: '' },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 100; i++) {
      try { await fetch(`${base2}/api/me`); break; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    for (const passcode of [undefined, '', 'anything']) {
      const r = await lan('boss@x.test', passcode, base2);
      assert.equal(r.status, 403);
      assert.equal(r.cookie, undefined);
    }
    const r = await lan('viewer@x.test', null, base2);
    assert.equal(r.status, 200);
  } finally {
    child.kill();
  }
});
