// Several owners from OWNER_EMAIL: parsing, sign-in, the role a session gets, and the start-up sync of the users table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Set before auth.js (and db.js) load: an empty throwaway DB, and env values .env must not override.
process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-owners-'));
process.env.OWNER_EMAIL = ' A@Gmail.com, b@gmail.com;c@gmail.com  ';
process.env.REQUIRE_AUTH_LOCAL = '1';
const { db } = await import('../src/db.js');
const auth = await import('../src/auth.js');

const lanReq = token => ({ headers: { host: '192.168.1.5:3080', cookie: `${auth.SESSION_COOKIE}=${token}` }, socket: { remoteAddress: '192.168.1.9' } });
const roleOf = email => auth.resolveAuth(lanReq(auth.createSession(email)), new URL('http://192.168.1.5:3080/')).role;
const row = email => db.prepare('SELECT owner, admin, allowed FROM users WHERE email = ?').get(email);

test('OWNER_EMAIL lists several emails, any separator, any case', () => {
  assert.deepEqual(auth.getOwnerEmails(), ['a@gmail.com', 'b@gmail.com', 'c@gmail.com']);
  assert.equal(auth.getOwnerEmail(), 'a@gmail.com');
  assert.ok(auth.isOwnerEmail('B@GMAIL.COM'));
  assert.ok(!auth.isOwnerEmail('d@gmail.com'));
});

test('every listed email signs in as owner; others need Admin Tools ticks', () => {
  for (const e of ['a@gmail.com', 'b@gmail.com', 'c@gmail.com']) {
    auth.recordUserLogin({ email: e, name: e, picture: null });
    assert.deepEqual({ ...row(e) }, { owner: 1, admin: 1, allowed: 1 });
    assert.equal(roleOf(e), 'owner');
  }
  auth.recordUserLogin({ email: 'd@gmail.com', name: 'd', picture: null });
  assert.equal(row('d@gmail.com').owner, 0);
  assert.equal(roleOf('d@gmail.com'), 'user');
  db.prepare('UPDATE users SET allowed = 1, admin = 1 WHERE email = ?').run('d@gmail.com');
  assert.equal(roleOf('d@gmail.com'), 'admin');
});

test('an Owner ticked by hand, or left from an older list, outlives a restart', () => {
  db.prepare('UPDATE users SET owner = 1, admin = 1, allowed = 1 WHERE email = ?').run('d@gmail.com'); // ticked in Admin Tools
  process.env.OWNER_EMAIL = 'a@gmail.com';
  auth.syncOwnersFromEnv();
  for (const e of ['a@gmail.com', 'b@gmail.com', 'd@gmail.com']) assert.equal(roleOf(e), 'owner', e);
  assert.ok(!auth.isOwnerEmail('b@gmail.com')); // off the list: its Owner tick can now be taken away in Admin Tools
  auth.recordUserLogin({ email: 'd@gmail.com', name: 'd', picture: null });
  assert.equal(row('d@gmail.com').owner, 1);
});

test('an empty OWNER_EMAIL leaves the table as it is', () => {
  process.env.OWNER_EMAIL = '';
  auth.syncOwnersFromEnv();
  assert.equal(row('a@gmail.com').owner, 1);
  assert.equal(roleOf('a@gmail.com'), 'owner');
});
