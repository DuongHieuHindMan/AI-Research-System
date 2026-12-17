// Ads module: every parser and type mapping on recorded / documented fixtures, key-gated sources without a key, the
// save / aggregate / list / retention logic and the Google source's request flow (stubbed fetch). Offline: no request is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ads');
const read = n => JSON.parse(fs.readFileSync(path.join(FIX, n), 'utf8'));
process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-ads-'));
process.env.APPPULSE_ADS_GOOGLE_GAP_MS = '1';
process.env.APPPULSE_ADS_GOOGLE_CLIENT = 'node'; // the tests stub fetch; the curl transport is covered by its own error-mapping test
process.env.APPPULSE_CURL = 'curl-does-not-exist';
delete process.env.META_AD_LIBRARY_TOKEN;
delete process.env.APPGROWING_API_KEY;
const { db } = await import('../src/db.js');
const { loadPlatforms, platform } = await import('../src/core/registry.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const { nameKey, dayOf, publishers, TYPE_IDS } = await import('../src/modules/adcreatives/util.js');
const google = (await import('../src/modules/adcreatives/sources/google-ads.js'));
const meta = (await import('../src/modules/adcreatives/sources/meta-ads.js'));
const grow = (await import('../src/modules/adcreatives/sources/appgrowing.js'));
const repo = await import('../src/modules/adcreatives/repo.js');
await loadPlatforms();
const ads = platform('adcreatives');

test('helpers: nameKey drops legal suffixes, dayOf takes seconds / ms / ISO', () => {
  assert.equal(nameKey('Supercell Oy'), 'supercell');
  assert.equal(nameKey('Century Games PTE. LTD.'), 'century games');
  assert.equal(nameKey('Nebula  Studio LLC'), 'nebula studio');
  assert.equal(nameKey('Grand Games A.Ş.'), nameKey('grand games a s'));
  assert.equal(dayOf('1796162534'), '2026-12-01');
  assert.equal(dayOf(1796162534000), '2026-12-01');
  assert.equal(dayOf('2026-12-01T10:00:00+0000'), '2026-12-01');
  assert.equal(dayOf('garbage'), null);
});

test('google: suggestions give accounts, only exact-name accounts with ads are picked', () => {
  const acc = google.parseSuggestions(read('google-suggestions.json'));
  assert.ok(acc.length >= 3 && acc.every(a => a.id.startsWith('AR')));
  const picked = google.pickAdvertisers(acc, 'supercell');
  assert.ok(picked.length >= 1 && picked.every(a => nameKey(a.name) === 'supercell'));
  assert.ok(!picked.some(a => /next/i.test(a.name)), 'a different company that starts with the name is not picked');
  assert.deepEqual(google.pickAdvertisers(acc, 'cell'), [], 'short keys need an exact match');
  assert.deepEqual(google.parseSuggestions({}), []);
  assert.throws(() => google.parseSuggestions({ 1: 'x' }), /Google Ads Transparency/);
});

test('google: creatives map to video / image / html with dates, thumbnail only when the source inlines one', () => {
  const { items, cursor, total } = google.parseCreatives(read('google-creatives.json'));
  assert.equal(items.length, 5);
  assert.ok(cursor && total >= 5);
  const by = t => items.filter(i => i.type === t);
  assert.equal(by('video').length, 2);
  assert.equal(by('image').length, 3);
  const inline = items.find(i => i.thumb_url);
  assert.match(inline.thumb_url, /^https:\/\/tpc\.googlesyndication\.com\/archive\/simgad\//);
  assert.equal(items.filter(i => !i.thumb_url).length, 3, 'script-rendered previews have no thumbnail');
  for (const i of items) {
    assert.match(i.id, /^google-ads:CR\d+$/);
    assert.equal(i.source, 'google-ads');
    assert.match(i.page_url, /^https:\/\/adstransparency\.google\.com\/advertiser\/AR\d+\/creative\/CR\d+/);
    assert.ok(i.first_seen <= i.last_seen && i.days_running >= 0);
    assert.equal(i.impressions, null);
  }
  const small = google.parseCreatives(read('google-creatives-small.json'));
  assert.equal(small.items.filter(i => i.type === 'text').length, 3);
  assert.equal(small.cursor, null);
  assert.deepEqual(google.parseCreatives({}).items, []);
});

test('google: a changed shape or an error answer throws', () => {
  const one = fs.readFileSync(path.join(FIX, 'google-creatives-small.json'), 'utf8');
  const bad = JSON.parse(one); bad[1][0][4] = 9;
  assert.throws(() => google.parseCreatives(bad), /loại mẫu lạ/);
  const noId = JSON.parse(one); delete noId[1][0][2];
  assert.throws(() => google.parseCreatives(noId), /thiếu id/);
  assert.throws(() => google.parseCreatives({ 2: 'com.google.apps.framework.request.BadRequestException: x', 5: 400 }), /BadRequestException/);
  assert.throws(() => google.parseCreatives([]), /không đúng định dạng/);
});

test('meta: documented shape -> rows without the token, reach as exact, bands as band, no stop = running', () => {
  const { items, next } = meta.parse(read('meta-ads.json'), '2026-12-17');
  assert.equal(items.length, 3);
  assert.equal(next, 'QVFJ');
  const [a, b] = items;
  assert.equal(a.id, 'meta-ads:1234567890123456');
  assert.equal(a.type, 'unknown');
  assert.equal(a.text, 'Clash Mini\nBuild your village. Play free!');
  assert.equal(a.last_seen, '2026-12-01');
  assert.equal(a.days_running, 10);
  assert.equal(a.impressions, 48210);
  assert.equal(a.impressions_kind, 'exact');
  assert.deepEqual(a.media, ['facebook', 'instagram']);
  assert.equal(b.last_seen, '2026-12-17');
  assert.equal(b.impressions_kind, 'band');
  assert.equal(b.impressions, 1000);
  assert.ok(!JSON.stringify(items).includes('SECRET_TOKEN'), 'the snapshot url carries the access token and must not be stored');
  assert.equal(a.page_url, 'https://www.facebook.com/ads/library/?id=1234567890123456');
  assert.throws(() => meta.parse({ error: { message: 'Invalid OAuth' } }), /Invalid OAuth/);
  assert.throws(() => meta.parse({ data: [{}] }), /thiếu id/);
});

test('appgrowing: SSE / JSON-RPC framing, cn mapping by mtype and file extension, global playable by format name', () => {
  const frame = obj => `event: message\ndata: ${JSON.stringify(obj)}\n\n`;
  const result = { content: [{ type: 'text', text: JSON.stringify(read('appgrowing-cn.json')) }] };
  assert.deepEqual(grow.payload(grow.parseRpc(frame({ jsonrpc: '2.0', id: 1, result }))), read('appgrowing-cn.json'));
  assert.deepEqual(grow.parseRpc(JSON.stringify({ result: { ok: 1 } })), { ok: 1 });
  assert.throws(() => grow.parseRpc(frame({ error: { code: -32001, message: 'Unauthorized' } })), /Unauthorized/);
  assert.throws(() => grow.parseRpc(frame({ result: { isError: true, content: [{ text: 'no points' }] } })), /no points/);
  assert.throws(() => grow.parseRpc('not json'), /MCP/);

  const cn = grow.parse(read('appgrowing-cn.json'));
  assert.deepEqual(cn.map(c => c.type), ['video', 'image', 'gif', 'html']);
  assert.equal(cn[0].id, 'appgrowing:9001');
  assert.equal(cn[0].thumb_url, 'https://cdn.example.test/p/9001.jpg');
  assert.equal(cn[0].advertiser, '示例三国');
  assert.equal(cn[0].days_running, 15);
  assert.equal(cn[2].first_seen, '2026-12-01');
  assert.equal(cn[1].thumb_url, 'https://cdn.example.test/i/9002.png');

  const gl = grow.parse(read('appgrowing-global.json'), 'global');
  assert.deepEqual(gl.map(c => c.type), ['video', 'playable']);
  assert.equal(gl[0].impressions, 1200000);
  assert.equal(gl[0].impressions_kind, 'estimate');
  assert.throws(() => grow.parse({ data: {} }), /AppGrowing/);
  assert.throws(() => grow.parse({ data: { domesticMaterialList: { data: [{ material: {} }] } } }), /thiếu id/);
});

test('key-gated sources run nothing without their key', async () => {
  for (const s of [meta.default, grow.default]) {
    const out = await s.fetch({ db });
    assert.deepEqual(out.items, []);
    assert.match(out.disabled, /thiếu/);
    assert.equal(out.report[0].error, null);
  }
});

test('save: replaces the advertisers a source read, keeps old rows for failed / empty / key-less sources, retention', async () => {
  const mk = (id, over = {}) => ({ id: `google-ads:${id}`, source: 'google-ads', type: 'video', advertiser: 'Supercell Oy', advertiser_id: 'AR1', game: '', text: '', first_seen: '2026-12-01', last_seen: '2026-12-16', days_running: 15, media: ['Google Ads'], extra: {}, ...over });
  const src = ads.sources.find(s => s.id === 'google-ads');
  const okRun = (items, raw = {}) => ({ source: src, items, raw: { report: [], covered: [], ...raw }, error: null });
  const gone = { source: src, items: [], raw: null, error: 'HTTP 429' };
  ads.sync.save([okRun([mk('A'), mk('B', { type: 'image' })], { covered: ['AR1'], state: { key: 'google-ads', value: { supercell: { t: 'x' } } } })]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ad_creatives').get().n, 2);
  assert.deepEqual(JSON.parse(db.prepare("SELECT value FROM ads_state WHERE key = 'google-ads'").get().value), { supercell: { t: 'x' } });
  ads.sync.save([gone]);
  ads.sync.save([okRun([])]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ad_creatives').get().n, 2, 'a failed or empty source keeps its rows');
  ads.sync.save([okRun([mk('B', { type: 'image' }), mk('C', { advertiser: 'Rovio Entertainment Oy', advertiser_id: 'AR2' })], { covered: ['AR1', 'AR2'] })]);
  assert.deepEqual(db.prepare('SELECT id FROM ad_creatives ORDER BY id').all().map(r => r.id), ['google-ads:B', 'google-ads:C'], 'A vanished from its advertiser so it is gone');
  db.prepare("UPDATE ad_creatives SET fetched_at = '2020-01-01T00:00:00.000Z' WHERE id = 'google-ads:C'").run();
  ads.sync.save([okRun([mk('D')])]);
  assert.deepEqual(db.prepare('SELECT id FROM ad_creatives ORDER BY id').all().map(r => r.id), ['google-ads:B', 'google-ads:D'], 'rows not re-read for 90 days are dropped');
});

test('lists: type / source / search filters, per-type and per-source counts, advertisers, source status, one creative', () => {
  db.exec('DELETE FROM ad_creatives');
  const today = new Date().toISOString().slice(0, 10);
  const ins = db.prepare(`INSERT INTO ad_creatives (id, source, type, advertiser, advertiser_key, advertiser_id, game, text, first_seen, last_seen, days_running, impressions, impressions_label, impressions_kind, fetched_at)
    VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const now = new Date().toISOString();
  ins.run('google-ads:1', 'google-ads', 'video', 'Supercell Oy', 'supercell', '', '', '2026-01-01', today, 100, null, '', '', now);
  ins.run('google-ads:2', 'google-ads', 'image', 'Supercell Oy', 'supercell', '', '', '2026-06-01', '2026-06-10', 9, null, '', '', now);
  ins.run('google-ads:3', 'google-ads', 'text', 'Rovio Entertainment Oy', 'rovio entertainment', '', '', '2026-12-01', today, 16, null, '', '', now);
  ins.run('appgrowing:4', 'appgrowing', 'playable', 'Example Runner', 'example runner', 'Example Runner', 'Run fast', '2026-11-01', today, 46, 50000, '~50,000', 'estimate', now);
  const srcs = ads.sources;
  const q = o => new URLSearchParams(o);
  const all = repo.listAds(q({}), srcs);
  assert.equal(all.total, 4);
  assert.equal(all.all, 4);
  assert.deepEqual(all.types.map(t => t.id), TYPE_IDS);
  assert.equal(all.types.find(t => t.id === 'playable').count, 1);
  assert.equal(all.rows[0].active, true);
  const video = repo.listAds(q({ type: 'video' }), srcs);
  assert.deepEqual(video.rows.map(r => r.id), ['google-ads:1']);
  assert.equal(video.types.find(t => t.id === 'image').count, 1, 'type chips count against the other filters, not against the type');
  assert.equal(repo.listAds(q({ source: 'appgrowing' }), srcs).total, 1);
  assert.equal(repo.listAds(q({ q: 'run fast' }), srcs).total, 1);
  assert.equal(repo.listAds(q({ active: '1' }), srcs).total, 3);
  assert.equal(repo.listAds(q({ advertiser: 'supercell' }), srcs).total, 2);
  assert.equal(repo.listAds(q({ q: '%' }), srcs).total, 0, 'LIKE wildcards in the search box are escaped');
  assert.deepEqual(repo.listAds(q({ sort: 'days', dir: 'desc' }), srcs).rows.map(r => r.days_running), [100, 46, 16, 9]);
  assert.equal(repo.listAds(q({ page: '2', page_size: '3' }), srcs).rows.length, 1);
  const sc = all.sources.find(s => s.id === 'appgrowing');
  assert.equal(sc.disabled, true);
  assert.deepEqual(sc.needsKey, ['APPGROWING_API_KEY']);

  const adv = repo.listAdvertisers(q({}));
  assert.equal(adv.total, 3);
  const top = adv.rows[0];
  assert.equal(top.key, 'supercell');
  assert.equal(top.creatives, 2);
  assert.equal(top.active, 1);
  assert.equal(top.longest, 100);
  assert.equal(top.longest_id, 'google-ads:1');
  assert.deepEqual(top.types, { video: 1, image: 1 });
  assert.deepEqual(adv.rows.find(r => r.key === 'example runner').games, ['Example Runner']);
  assert.equal(repo.listAdvertisers(q({ type: 'playable' })).total, 1);

  const st = repo.listSources(ads.sources);
  assert.deepEqual(st.map(s => s.id), ['google-ads', 'meta-ads', 'appgrowing']);
  assert.equal(st.find(s => s.id === 'google-ads').creatives, 3);
  assert.equal(st.find(s => s.id === 'google-ads').disabled, false);
  assert.equal(st.find(s => s.id === 'meta-ads').disabled, true);

  const one = repo.getAd('google-ads:1');
  assert.equal(one.advertiser_totals.creatives, 2);
  assert.equal(repo.getAd('nope'), null);
});

test('publishers: read from every game table that exists, merged by name key, most games first', () => {
  db.exec("DELETE FROM apps; INSERT INTO apps (store, id, kind, title, developer) VALUES ('gp', 'a1', 'game', 'A', 'Playrix'), ('gp', 'a2', 'game', 'B', 'Playrix'), ('gp', 'a3', 'game', 'C', 'Tiny Ltd'), ('gp', 'a4', 'app', 'Tool', 'ToolCo');");
  const p = publishers(db);
  assert.equal(p[0].key, 'playrix');
  assert.equal(p[0].games, 2);
  assert.ok(p.some(x => x.key === 'tiny') && !p.some(x => x.key === 'toolco'), 'non-game apps are not publishers');
});

test('google fetch: resolves publishers once, pages creatives, saves a cursor, stops on 429 and keeps what it read', async () => {
  db.exec("DELETE FROM apps; DELETE FROM ad_creatives; DELETE FROM ads_state; INSERT INTO apps (store, id, kind, title, developer) VALUES ('gp', 'a1', 'game', 'A', 'Supercell'), ('gp', 'a2', 'game', 'B', 'Zzz Missing Studio');");
  const sug = read('google-suggestions.json');
  const big = read('google-creatives.json');
  const calls = [];
  const realFetch = globalThis.fetch;
  let throttle = false;
  globalThis.fetch = async (url, init) => {
    const method = String(url).match(/SearchService\/(\w+)/)[1];
    const req = JSON.parse(decodeURIComponent(String(init.body).replace(/^f\.req=/, '')));
    calls.push({ method, req });
    if (throttle && method === 'SearchCreatives') return new Response('<html>captcha</html>', { status: 429 });
    const body = method === 'SearchSuggestions' ? (req[1] === 'Supercell' ? sug : {}) : { ...big, 2: undefined };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try {
    const out = await google.default.fetch({ db });
    assert.ok(out.items.length > 0 && out.items.every(i => i.extra.publisher === 'Supercell'));
    assert.deepEqual(calls.filter(c => c.method === 'SearchSuggestions').map(c => c.req[1]).sort(), ['Supercell', 'Zzz Missing Studio']);
    const cr = calls.find(c => c.method === 'SearchCreatives').req;
    assert.equal(cr[2], 100);
    assert.deepEqual(cr[3][14], [1], 'only creatives served on Google Play are asked for');
    assert.deepEqual(cr[3][13][1].length, 1);
    assert.deepEqual(out.state.value.supercell.ids.length > 0, true);
    assert.deepEqual(out.state.value['zzz missing studio'].ids, []);
    // second round: the resolved account is reused (no suggestion call for it), the unresolved publisher is asked again
    calls.length = 0;
    ads.sync.save([{ source: ads.sources.find(x => x.id === 'google-ads'), items: out.items, raw: out, error: null }]);
    const out2 = await google.default.fetch({ db });
    assert.ok(!calls.some(c => c.method === 'SearchSuggestions' && c.req[1] === 'Supercell'));
    assert.ok(out2.items.length > 0);
    // throttled: every creatives call answers 429 -> the source fails, so save() keeps old rows
    throttle = true;
    calls.length = 0;
    await assert.rejects(google.default.fetch({ db }), /HTTP 429/);
    assert.ok(calls.filter(c => c.method === 'SearchCreatives').length <= 1, 'stops at the first 429');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('sync runner: the module syncs end to end with the key-less sources reported as disabled', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 200 });
  try {
    db.exec("DELETE FROM apps; DELETE FROM ads_state;");
    const res = await runPlatformSync(ads);
    assert.equal(res.errors, 0);
    assert.ok(res.report.some(r => /disabled: missing META_AD_LIBRARY_TOKEN/.test(r.note ?? '')));
    assert.ok(res.report.some(r => /disabled: missing APPGROWING_API_KEY/.test(r.note ?? '')));
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---- advertiser matching: an account is kept only when it has creatives served on Google Play ----
function stubGoogle(handler) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const method = String(url).match(/SearchService\/(\w+)/)[1];
    const req = JSON.parse(decodeURIComponent(String(init.body).replace(/^f\.req=/, '')));
    calls.push({ method, req });
    return new Response(JSON.stringify(handler(method, req)), { status: 200 });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const NEBULA = 'AR09665370256612261889', PLAYTIKA = 'AR10706991454724554753';
// Playtika's suggestion is hand-built (real account id / name, minimal shape); the creatives answers are recorded.
const sugOf = (name, id) => ({ 1: [{ 1: { 1: name, 2: id, 3: 'XX', 4: { 2: { 1: '10', 2: '20' } } } }] });
const surfaceAnswers = (method, req) => {
  if (method === 'SearchSuggestions') return req[1] === 'Playtika' ? sugOf('Playtika Ltd.', PLAYTIKA) : nameKey(req[1]) === 'nebula studio' ? read('google-suggestions-nebula.json') : {};
  const id = req[3][13][1][0], surface = req[3][14]?.[0];
  if (id === PLAYTIKA) return read('google-play-playtika.json');
  if (id === NEBULA) return surface ? read('google-play-empty.json') : read('google-any-nebula.json'); // the shop has no Google Play creative, only other surfaces
  return {};
};
const resetAds = () => db.exec('DELETE FROM ad_creatives; DELETE FROM ads_state; DELETE FROM apps WHERE 1 = 1');

test('google match: a knife-shop account with no Google Play creative is rejected, a game publisher with Play creatives is kept', async () => {
  const stub = stubGoogle(surfaceAnswers);
  try {
    const shop = await google.readAccount({ id: NEBULA, name: 'Nebula Studio LLC' });
    assert.equal(shop.kept, false);
    assert.match(shop.reason, /Google Play/);
    assert.deepEqual(shop.items, []);
    const game = await google.readAccount({ id: PLAYTIKA, name: 'Playtika Ltd.' });
    assert.equal(game.kept, true);
    assert.deepEqual([...new Set(game.items.map(i => i.type))], ['video']);
    assert.ok(game.items.every(i => i.extra.surface === 'play'));
    const forced = await google.readAccount({ id: NEBULA, name: 'Nebula Studio LLC' }, { allow: [NEBULA] });
    assert.equal(forced.kept, true, 'the allow list overrides the rejection');
    assert.ok(forced.items.every(i => i.extra.surface === 'all'));
  } finally { stub.restore(); }
});

test('google fetch: rejects the shop, keeps the game publisher, remembers the rejection, honours block / allow lists', async () => {
  resetAds();
  db.exec("INSERT INTO apps (store, id, kind, title, developer) VALUES ('gp', 'p1', 'game', 'Slots', 'Playtika'), ('gp', 'n1', 'game', 'Nebula Game', 'Nebula  Studio');");
  const stub = stubGoogle(surfaceAnswers);
  try {
    const out = await google.default.fetch({ db, settings: {} });
    assert.ok(out.items.length === 4 && out.items.every(i => i.advertiser_id === PLAYTIKA));
    assert.ok(out.rejected.some(r => r.id === NEBULA && /Google Play/.test(r.reason)), 'rejected accounts are reported with the reason');
    assert.ok(out.report.some(r => /loại Nebula Studio LLC/.test(r.note ?? '')));
    const st = out.state.value['nebula studio'];
    assert.deepEqual(st.ids, []);
    assert.ok(st.rejected.length >= 1);
    // rejected accounts are not asked again for 14 days
    ads.sync.save([{ source: ads.sources.find(x => x.id === 'google-ads'), items: out.items, raw: out, error: null }]);
    stub.calls.length = 0;
    await google.default.fetch({ db, settings: {} });
    assert.ok(!stub.calls.some(c => c.method === 'SearchSuggestions' && nameKey(c.req[1]) === 'nebula studio'));
    // allow list: the same account is kept (read on every surface)
    db.exec('DELETE FROM ads_state WHERE 1 = 1');
    const allowed = await google.default.fetch({ db, settings: { allow: [NEBULA] } });
    assert.ok(allowed.items.some(i => i.advertiser_id === NEBULA && i.extra.surface === 'all'));
    // block list: even a Play account is dropped
    db.exec('DELETE FROM ads_state WHERE 1 = 1');
    const blocked = await google.default.fetch({ db, settings: { block: [PLAYTIKA] } });
    assert.ok(!blocked.items.some(i => i.advertiser_id === PLAYTIKA));
    assert.ok(blocked.rejected.some(r => r.id === PLAYTIKA && /block/.test(r.reason)));
  } finally { stub.restore(); }
});

test('curl transport: a missing binary is a clear error, not a hang', async () => {
  await assert.rejects(google._curlPost('https://adstransparency.google.com/', 'f.req=%7B%7D'), /không tìm thấy curl-does-not-exist/);
});
