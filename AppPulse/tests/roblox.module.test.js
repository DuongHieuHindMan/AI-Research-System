// Recorded-shape fixtures, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromCard } from '../src/modules/roblox/lib.js';
import details from '../src/modules/roblox/sources/details.js';

test('roblox: card -> item + exact metrics', () => {
  const c = fromCard({ universeId: 383310974, rootPlaceId: 920587237, name: 'Adopt Me!', playerCount: 268868, totalUpVotes: 9, totalDownVotes: 1 });
  assert.equal(c.item.id, '383310974');
  assert.equal(c.item.url, 'https://www.roblox.com/games/920587237');
  assert.deepEqual(c.metrics.map(m => m.metric), ['ccu', 'likes', 'dislikes']);
  assert.equal(fromCard({ universeId: 1 }), null);
});

test('roblox: placeholder Games API rows are rejected, never stored as zeros', async () => {
  const real = globalThis.fetch;
  const body = o => new Response(JSON.stringify(o));
  globalThis.fetch = async url => {
    url = String(url);
    if (url.includes('get-sort-content')) return body({ games: [{ universeId: 5, name: 'X' }] });
    if (url.includes('/v1/games?')) return body({ data: [{ id: 0, name: '[TITLE UNAVAILABLE]', created: '0001-01-01T05:51:00Z', visits: 0 }] });
    return body({ data: [] });
  };
  try { await assert.rejects(details.fetch(), /placeholder/); } finally { globalThis.fetch = real; }
});
