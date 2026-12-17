// The frontend builds its platform sections, sync boxes and history from /api/platforms (public/sections.js):
// the shared files may not name a platform module. The per-platform *-ui.js files and ui.js's logo table are exempt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SHARED = ['app.js', 'sections.js', 'generic-ui.js', 'sync-ui.js'];

test('shared frontend files name no platform module id', () => {
  const ids = fs.readdirSync(path.join(PUBLIC, '..', 'src', 'modules')).filter(id => id !== 'mobile');
  const re = new RegExp(`['"\`](${ids.join('|')})['"\`]|SECTION_KINDS`);
  for (const f of SHARED) {
    const code = fs.readFileSync(path.join(PUBLIC, f), 'utf8').replace(/\/\/.*$/gm, '');
    const hit = code.match(re);
    assert.equal(hit, null, `public/${f} names platform "${hit?.[0]}"`);
  }
});
