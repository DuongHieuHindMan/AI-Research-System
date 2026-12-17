// Release / last-update dates, offline: Steam News patch posts, itch updateDate, CCUCheck created/updated, PS product-page release date.
// Fixtures: trimmed real answers recorded 2026-12-16 (tests/fixtures/steam/news.json, web/itch.xml, console/ps-product.html, roblox/ccucheck.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-dates-'));
Object.assign(process.env, { APPPULSE_STEAM_NEWS_PER_SYNC: '3', APPPULSE_PS_DATES_PER_SYNC: '2', APPPULSE_PS_DATES_CONCURRENCY: '2' });
const F = f => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const steam = (await import('../src/modules/steam/index.js')).default;
const repo = await import('../src/modules/steam/repo.js');
const news = await import('../src/modules/steam/sources/steam-news.js');
const consoleMod = (await import('../src/modules/console/index.js')).default;
const { parseReleaseDate, pending, fillDates } = await import('../src/modules/console/ps-dates.js');
const { parse: parseItch } = await import('../src/modules/web/sources/itch.js');
const { parse: parseCcu, pickDetails } = await import('../src/modules/roblox/sources/ccucheck.js');
migrateCore(db); steam.migrate(db); consoleMod.migrate(db);

async function withFetch(route, fn) {
  const real = globalThis.fetch, realTimeout = globalThis.setTimeout, calls = [];
  globalThis.fetch = async (url, init) => { calls.push(String(url)); const r = route(String(url), init); return typeof r === 'number' ? new Response('', { status: r }) : new Response(typeof r === 'string' ? r : JSON.stringify(r)); };
  globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms > 60000 ? ms : 0, ...a);
  try { return await fn(calls); } finally { globalThis.fetch = real; globalThis.setTimeout = realTimeout; }
}

// ---- Steam News
const NEWS = JSON.parse(F('steam/news.json'));

test('steam-news parse: newest patchnotes / update-titled post wins; non-update posts and empty news give no date', () => {
  assert.deepEqual(news.parse(NEWS['730'], '730'), {
    last_update: new Date(1795474927 * 1000).toISOString().slice(0, 10),
    last_update_title: 'Counter-Strike 2 Update', last_update_url: `https://store.steampowered.com/news/app/730/view/${NEWS['730'].appnews.newsitems[2].gid}`,
  }, 'the two newer posts (tournament news) are skipped');
  const er = news.parse(NEWS['1245620'], '1245620');
  assert.equal(er.last_update_title, 'Patch Notes Version 1.17', 'title regex, no patchnotes tag');
  assert.equal(news.parse({}, '1'), null, 'Valve answers {} for an app with no news');
  assert.equal(news.parse({ appnews: { newsitems: [{ date: 5, title: 'Sale!', gid: '1' }] } }, '1'), null);
  assert.throws(() => news.parse({ appnews: {} }, '1'), /cấu trúc/);
  assert.throws(() => news.parse('<html>', '1'), /cấu trúc/);
});

test('steam-news sync: hot apps only, never-checked first then stalest, 3-day recheck, cap, stored on steam_games', async () => {
  const ins = db.prepare('INSERT INTO steam_games (id, title, developer, ccu, news_at) VALUES (?, ?, ?, ?, ?)');
  const now = Date.now(), ago = d => new Date(now - d * 864e5).toISOString();
  ins.run('730', 'CS2', 'V', 900, null); ins.run('1245620', 'ER', 'F', 500, ago(5)); ins.run('7', 'Fresh', 'X', 800, ago(1));
  ins.run('8', 'Cold', 'X', 0, null); ins.run('9', 'Hot2', 'X', 100, null); ins.run('10', 'Hot3', 'X', 50, ago(10)); ins.run('11', 'Hot4', 'X', 10, null);
  assert.deepEqual(news.candidates(db, now), ['730', '9', '11', '10', '1245620'], 'never checked (ccu desc), then stalest; "7" checked 1 day ago and "8" not hot are left out');
  steam.sources = [{ ...news.default, label: 'news' }];
  const asked = [];
  await withFetch(url => { const id = new URL(url).searchParams.get('appid'); asked.push(id); return NEWS[id] ?? {}; }, async calls => {
    const out = await runPlatformSync(steam);
    assert.equal(out.errors, 0);
    assert.equal(calls.length, 3, 'APPPULSE_STEAM_NEWS_PER_SYNC = 3');
    assert.ok(calls.every(u => u.includes('feeds=steam_community_announcements') && u.includes('count=10')));
  });
  const row = id => db.prepare('SELECT last_update, last_update_title, last_update_url, news_at FROM steam_games WHERE id = ?').get(id);
  assert.equal(row('730').last_update_title, 'Counter-Strike 2 Update');
  assert.equal(row('9').last_update, null);
  assert.ok(row('9').news_at, 'checked without an update post: not asked again for 3 days');
  assert.deepEqual(asked.sort(), ['11', '730', '9']);
  assert.deepEqual(news.candidates(db, Date.now()), ['10', '1245620'], 'the 3 asked apps drop out');
  // the list / detail API carries it (and only when known)
  const tab = repo.listSteamTab(new URLSearchParams('tab=all&sort=updated&dir=desc'), steam);
  assert.equal(tab.rows[0].id, '730');
  assert.equal(tab.rows[0].updated_title, 'Counter-Strike 2 Update');
  assert.equal((await repo.getSteamGame('9')).updated, undefined);
  assert.equal((await repo.getSteamGame('730')).updated_url.startsWith('https://store.steampowered.com/news/app/730/view/'), true);
});

test('steam-news: a changed answer shape fails the source; 429 is retried', async () => {
  db.prepare("UPDATE steam_games SET news_at = NULL WHERE id = '10'").run();
  await assert.rejects(withFetch(() => ({ unexpected: true }), () => news.default.fetch({ db })), /đổi cấu trúc/);
  let first = true;
  const out = await withFetch(url => { if (first) { first = false; return 429; } return NEWS[new URL(url).searchParams.get('appid')] ?? {}; }, () => news.default.fetch({ db }));
  assert.ok(out.items.length >= 1 && out.items.every(i => i.news_at));
});

// ---- itch
test('itch parse: updateDate -> updated, pubDate stays released', () => {
  const g = parseItch(F('web/itch.xml'))[0];
  assert.equal(g.released, '2023-05-28');
  assert.equal(g.updated, '2026-12-11');
});

// ---- CCUCheck (Roblox)
test('ccucheck: created/updated on Roblox, bad dates ignored, details picked never-read first then stalest', () => {
  const { top, charts, game } = JSON.parse(F('roblox/ccucheck.json'));
  const out = parseCcu(top, charts, [game, { ...game, place_id: '5', name: 'Bad', created_on_roblox: '0001-01-01T00:00:00Z', updated_on_roblox: '0001-01-01' }]);
  const adopt = out.items.find(i => i.id === '920587237');
  assert.equal(adopt.released, '2017-07-14');
  assert.deepEqual([adopt.extra.updated, adopt.extra.updated_src, adopt.extra.links.ccucheck], ['2026-12-15', 'ccucheck', 'https://ccucheck.com/games/920587237']);
  const bad = out.items.find(i => i.id === '5');
  assert.equal(bad.released, undefined);
  assert.equal(bad.extra.updated, undefined);

  db.exec("INSERT INTO games (platform, id, title, url, extra_json) VALUES ('roblox', 'u1', 'A', 'https://www.roblox.com/games/101', '{\"details_at\":\"2026-12-01\"}'), ('roblox', 'u2', 'B', 'https://www.roblox.com/games/102', '{\"details_at\":\"2026-11-01\"}'), ('roblox', 'u3', 'C', 'https://www.roblox.com/games/103', '{\"details_at\":\"" + new Date().toISOString().slice(0, 10) + "\"}')");
  const board = ['103', '101', '102', '104', '105'].map(place_id => ({ place_id }));
  process.env.APPPULSE_CCUCHECK_DETAILS = '4';
  try {
    assert.deepEqual(pickDetails(db, board).map(g => g.place_id), ['104', '105', '102', '101'], 'unread first (board order), then oldest; 103 was read today');
    process.env.APPPULSE_CCUCHECK_DETAILS = '2';
    assert.equal(pickDetails(db, board).length, 2);
  } finally { delete process.env.APPPULSE_CCUCHECK_DETAILS; }
});

// ---- PlayStation release date
test('ps-dates parseReleaseDate: date of the product page, null without one, throws on a non-store page', () => {
  assert.equal(parseReleaseDate(F('console/ps-product.html')), '2027-04-29');
  assert.equal(parseReleaseDate('<script id="__NEXT_DATA__">{"cache":{}}</script>'), null);
  assert.throws(() => parseReleaseDate('<html>blocked</html>'), /cấu trúc/);
});

test('ps-dates: rows with a date are skipped, the rest go by a cursor in id order, capped per sync; old dates survive a re-sync', async () => {
  assert.deepEqual(pending([{ id: 'a', released: '2020-01-01' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], 'b'), ['c', 'd']);
  assert.deepEqual(pending([{ id: 'b' }, { id: 'c' }], 'c'), ['b', 'c'], 'past the end = a new round');
  db.prepare("INSERT INTO console_games (platform, id, title, released) VALUES ('ps', 'p1', 'One', '2019-05-05')").run();
  const mk = id => ({ id, store_url: `https://store.playstation.com/en-us/product/${id}`, released: null });
  const items = ['p1', 'p2', 'p3', 'p4', 'p5'].map(mk);
  const html = F('console/ps-product.html');
  const out = await withFetch(() => html, async calls => {
    const o = await fillDates(db, items);
    assert.equal(calls.length, 2, 'APPPULSE_PS_DATES_PER_SYNC = 2');
    return o;
  });
  assert.equal(items[0].released, '2019-05-05', 'kept from the stored row, no request');
  assert.deepEqual(items.map(g => g.released), ['2019-05-05', '2027-04-29', '2027-04-29', null, null]);
  assert.equal(out.state['ps.dates.next'], 'p3');
  // save() keeps the cursor, and the next sync resumes after it: p4, p5
  const row = g => ({ platform: 'ps', id: g.id, title: g.id, publisher: null, genre: null, sub_platforms: [], cover: null, hero: null, released: g.released, price: 0, base_price: 0, discount_pct: 0, currency: 'USD', score: null, ratings: null, rank: 1, chart: 'c', store_url: g.store_url, tags: [], screenshots: [], description: '' });
  consoleMod.sync.save([{ source: { id: 'ps', label: 'ps' }, items: items.map(row), raw: out, error: null }]);
  assert.equal(db.prepare("SELECT value FROM console_state WHERE key = 'ps.dates.next'").get().value, 'p3');
  const again = ['p1', 'p2', 'p3', 'p4', 'p5'].map(mk);
  await withFetch(() => html, async calls => {
    await fillDates(db, again);
    assert.deepEqual(calls.map(u => u.split('/').pop()), ['p4', 'p5']);
  });
  assert.deepEqual(again.map(g => g.released), ['2019-05-05', '2027-04-29', '2027-04-29', '2027-04-29', '2027-04-29']);
});

test('ps-dates: 429 lowers the workers and never fails the catalog', async () => {
  const items = ['q1', 'q2'].map(id => ({ id, store_url: `https://store.playstation.com/en-us/product/${id}`, released: null }));
  const out = await withFetch(() => 429, () => fillDates(db, items));
  assert.match(out.note, /lỗi 2/);
  assert.deepEqual(items.map(g => g.released), [null, null]);
});
