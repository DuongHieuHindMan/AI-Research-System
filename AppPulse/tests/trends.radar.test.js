// Trend Radar: every source parser on a trimmed recorded answer (changed shape throws), save() into trend_terms, scoring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-radar-'));
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { default: trends } = await import('../src/modules/trends/index.js');
const { radar, termDetail, FORMULA } = await import('../src/modules/trends/radar.js');
const { termKey, parseCount } = await import('../src/modules/trends/util.js');
const fx = f => fs.readFileSync(new URL(`./fixtures/trends/${f}`, import.meta.url), 'utf8');
migrateCore(db);
trends.migrate(db);

test('termKey joins across languages: diacritics, #, punctuation; CJK and kana voicing kept', () => {
  assert.equal(termKey('#Liên Quân  Mobile!'), 'lien quan mobile');
  assert.equal(termKey('Đặc biệt'), 'dac biet');
  assert.equal(termKey('ガンダム'), 'ガンダム');
  assert.equal(termKey('原神：4.0'), '原神 4 0');
  assert.equal(parseCount('81.0K tweets'), 81000);
  assert.equal(parseCount('114万'), 1140000);
});

test('google-trends RSS: rows keep the old shape', async () => {
  const { parseRss } = await import('../src/modules/trends/sources/google-trends.js');
  const rows = parseRss(fx('google-trends-vn.xml'), 'VN');
  assert.equal(rows.length, 3);
  for (const k of ['id', 'source', 'geo', 'keyword', 'traffic', 'traffic_num', 'is_gaming', 'rank', 'picture', 'news_title', 'news_url', 'news_source', 'published_at']) assert.ok(k in rows[0], k);
  assert.ok(rows[0].keyword && rows[0].traffic_num > 0);
});

test('x-trends: getdaytrends rows with tweet volume, trends24 fallback, changed shape throws', async () => {
  const { parseGetDayTrends, parseTrends24 } = await import('../src/modules/trends/sources/x-trends.js');
  const a = parseGetDayTrends(fx('getdaytrends-vn.html'), 'VN');
  assert.equal(a.length, 6);
  assert.deepEqual([a[0].rank, a[0].geo, a[0].score > 0], [1, 'VN', true]);
  const b = parseTrends24(fx('trends24-vn.html'), 'VN');
  assert.equal(b.length, 6);
  assert.equal(b[0].score, 81537);
  assert.throws(() => parseGetDayTrends('<html></html>', 'VN'), /getdaytrends/);
  assert.throws(() => parseTrends24('<html></html>', 'VN'), /trends24/);
});

test('baidu / bilibili / douyin / weibo: rank, term, heat; changed shape throws', async () => {
  const { parseBaidu } = await import('../src/modules/trends/sources/baidu.js');
  const { parseBilibili } = await import('../src/modules/trends/sources/bilibili.js');
  const { parseDouyin } = await import('../src/modules/trends/sources/douyin.js');
  const { parseTophubWeibo } = await import('../src/modules/trends/sources/weibo.js');
  const ba = parseBaidu(JSON.parse(fx('baidu.json')));
  assert.equal(ba.length, 6);
  assert.ok(ba[0].score > 0 && ba[0].geo === 'CN');
  assert.equal(parseBilibili(JSON.parse(fx('bilibili.json'))).length, 6);
  const dy = parseDouyin(JSON.parse(fx('douyin.json')));
  assert.equal(dy.length, 6);
  assert.ok(dy[0].score > 1e6);
  const wb = parseTophubWeibo(fx('tophub-weibo.html'));
  assert.equal(wb.length, 5);
  assert.ok(wb[0].score > 0 && wb[0].rank === 1);
  for (const [fn, bad] of [[parseBaidu, {}], [parseBilibili, { code: 0 }], [parseDouyin, { status_code: 0 }]]) assert.throws(() => fn(bad));
  assert.throws(() => parseTophubWeibo('<table></table>'), /tophub/);
});

test('wikipedia: main page and special pages dropped, views kept; gravity charts; changed shape throws', async () => {
  const { parseWikipedia } = await import('../src/modules/trends/sources/wikipedia.js');
  const { parseGravity } = await import('../src/modules/trends/sources/tiktok-games.js');
  const w = parseWikipedia(JSON.parse(fx('wikipedia-vi.json')), 'VN', 'vi', 100);
  assert.ok(w.length >= 5 && w.every(r => !/Trang Chính|Đặc biệt/.test(r.term)));
  assert.equal(w[0].rank, 1);
  assert.throws(() => parseWikipedia({}, 'VN', 'vi'), /wikipedia/);
  const tt = parseGravity(fx('gravity-tiktok.html'), 'u', ['tiktok_minigame']);
  assert.equal(tt.length, 3);
  assert.equal(tt[0].is_game, 1);
  assert.ok(parseGravity(fx('gravity-douyin.html'), 'u', ['popularity', 'fresh_game']).length >= 3);
  assert.throws(() => parseGravity(fx('gravity-tiktok.html'), 'u', ['nope']), /gravity/);
  assert.throws(() => parseGravity('<html></html>', 'u', ['x']), /gravity/);
});

test('youtube-api / reddit: parse the documented shapes; silent (disabled, no error) without keys', async () => {
  const { parseYoutubeApi, default: yt } = await import('../src/modules/trends/sources/youtube-api.js');
  const { parseReddit, default: rd } = await import('../src/modules/trends/sources/reddit.js');
  const y = parseYoutubeApi(JSON.parse(fx('youtube-api.json')), 'VN');
  assert.deepEqual(y.map(r => r.is_game), [1, 0]);
  const r = parseReddit(JSON.parse(fx('reddit-hot.json')));
  assert.deepEqual(r.map(x => x.term), ['New Zelda screenshot']); // stickied dropped
  assert.throws(() => parseYoutubeApi({}, 'VN'));
  assert.throws(() => parseReddit({}));
  for (const k of ['YOUTUBE_API_KEY', 'REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET']) delete process.env[k];
  for (const s of [yt, rd]) {
    const out = await s.fetch();
    assert.equal(out.items.length, 0);
    assert.match(out.disabled, /thiếu/);
    assert.equal(out.report[0].error, null);
  }
});

// ---- scoring on a controlled history ----
const src = (id, items, error = null) => ({ source: { id, label: id }, items, metrics: [], raw: error ? null : { items, report: [{ source: id, count: items.length, error: null }] }, error });
const T = (term, rank, geo = 'VN', extra = {}) => ({ geo, term, rank, score: null, score_label: '', url: '', ...extra });
const platform = { sources: [{ id: 'x-trends', label: 'X' }, { id: 'baidu', label: 'Baidu' }, { id: 'youtube-api', label: 'YouTube (API)', needsKey: ['YOUTUBE_API_KEY'] }, { id: 'youtube', label: 'yt' }] };
const P = o => ({ get: k => o[k] ?? null });
const day = n => new Date(Date.now() - n * 86400e3).toLocaleDateString('en-CA');

test('first day has no history: nothing is "new", momentum 1', () => {
  trends.sync.save([src('x-trends', [T('Brand New', 1), T('Old Topic', 5)])]);
  const out = radar(P({}), platform);
  assert.equal(out.hasHistory, false);
  assert.ok(out.rows.every(r => r.momentum === 1 && !r.isNew));
  db.exec('DELETE FROM trend_terms');
});

test('coverage x momentum / (1 + supply): new, rising, supply, filters, tabs, retention', () => {
  const ins = db.prepare("INSERT INTO trend_terms (source, geo, term, term_key, rank, score_label, url, category, is_game, day) VALUES (?, ?, ?, ?, ?, '', '', '', 0, ?)");
  ins.run('x-trends', 'VN', 'Old Topic', 'old topic', 5, day(1));
  ins.run('x-trends', 'VN', 'Rising', 'rising', 20, day(1));
  ins.run('x-trends', 'VN', 'Ancient', 'ancient', 1, day(100)); // beyond retention
  db.prepare("INSERT INTO games (platform, id, title) VALUES ('steam', '1', 'Minecraft Dungeons')").run();
  trends.sync.save([
    src('x-trends', [T('Old Topic', 5), T('Rising', 4), T('Brand New', 1), T('Minecraft', 2), T('Minecraft', 9, 'US')]),
    src('baidu', [T('brand new', 3), T('minecraft', 1)]),
    src('youtube-api', [], null),
    src('weibo', [T('x', 1)], 'HTTP 500'),
  ]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM trend_terms WHERE term_key = 'ancient'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM trend_terms WHERE source = 'weibo'").get().n, 0);

  const o = radar(P({}), platform);
  const by = Object.fromEntries(o.rows.map(r => [r.key, r]));
  assert.equal(o.hasHistory, true);
  assert.deepEqual([by['brand new'].coverage, by['brand new'].isNew, by['brand new'].momentum, by['brand new'].supply, by['brand new'].opportunity], [2, true, 3, 0, 6]);
  assert.deepEqual([by.minecraft.coverage, by.minecraft.supply, by.minecraft.opportunity], [2, 1, 3]); // 2 * 3 / (1 + 1)
  assert.equal(by.rising.improve, 16);
  assert.equal(by.rising.momentum, +(1 + 16 / 15).toFixed(2));
  assert.deepEqual([by['old topic'].momentum, by['old topic'].isNew], [1, false]);
  assert.equal(o.rows[0].key, 'brand new');
  assert.ok(FORMULA.includes('÷'));

  assert.deepEqual(radar(P({ tab: 'cross' }), platform).rows.map(r => r.key).sort(), ['brand new', 'minecraft']);
  assert.deepEqual(radar(P({ tab: 'x-trends' }), platform).rows.map(r => r.key), ['brand new', 'minecraft', 'rising', 'old topic', 'minecraft']); // one row per (geo, term)
  assert.deepEqual(radar(P({ topic: 'game' }), platform).rows.map(r => r.key), ['minecraft']);
  assert.deepEqual(radar(P({ geo: 'US' }), platform).rows.map(r => r.key), ['minecraft']);
  assert.deepEqual(radar(P({ q: 'brand' }), platform).rows.map(r => r.key), ['brand new']);
  const st = Object.fromEntries(o.sources.map(s => [s.id, s.status]));
  assert.deepEqual(st, { 'x-trends': 'ok', baidu: 'ok', 'youtube-api': 'disabled' });

  const d = termDetail(P({ key: 'minecraft' }));
  assert.equal(d.series.length, 3); // x VN, x US, baidu VN
  assert.equal(d.games[0].title, 'Minecraft Dungeons');
});

test('re-sync the same day replaces that source\'s rows of the day, keeps other days', () => {
  trends.sync.save([src('x-trends', [T('Only One', 1)])]);
  const today = day(0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM trend_terms WHERE source = 'x-trends' AND day = ?").get(today).n, 1);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM trend_terms WHERE source = 'x-trends' AND day = ?").get(day(1)).n >= 2);
});
