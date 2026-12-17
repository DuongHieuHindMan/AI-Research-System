// Builds tests/fixtures/apppulse.db from the local DB: a consistent snapshot with personal data scrubbed.
// Usage: node tests/make-fixture.js [source.db]   (default data/apppulse.db; safe while the server runs)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] || path.join(ROOT, 'data', 'apppulse.db');
const out = path.join(ROOT, 'tests', 'fixtures', 'apppulse.db');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.rmSync(out, { force: true });

// VACUUM INTO reads a consistent snapshot even with the WAL still open by a running server.
new DatabaseSync(src).exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`);

const db = new DatabaseSync(out);
const users = db.prepare('SELECT rowid, email FROM users ORDER BY rowid').all();
const fake = new Map(users.map((u, i) => [u.email, `user${i + 1}@example.test`]));
db.exec('BEGIN');
for (const [real, f] of fake) {
  db.prepare('UPDATE users SET email = ?, name = ?, picture = NULL WHERE email = ?').run(f, f.split('@')[0], real);
  for (const t of ['favorites', 'playlists']) db.prepare(`UPDATE ${t} SET user_email = ? WHERE user_email = ?`).run(f, real);
}
db.exec(`DELETE FROM visits; DELETE FROM telegram_chats; DELETE FROM telegram_log; UPDATE users SET share_token = NULL;`);
db.exec('COMMIT');
db.exec('VACUUM');
const leftover = users.filter(u => db.prepare('SELECT 1 FROM favorites WHERE user_email = ? UNION SELECT 1 FROM playlists WHERE user_email = ?').get(u.email, u.email));
if (leftover.length) throw new Error('real emails left in fixture');
console.log('fixture written:', out, fs.statSync(out).size, 'bytes,', users.length, 'users scrubbed');
