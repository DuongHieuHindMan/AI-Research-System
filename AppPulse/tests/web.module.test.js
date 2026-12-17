// Web Game module: every source's parse() on a trimmed recorded response, the additive migration, the shared-table merge
// across sites and the per-site listing. Offline: no request is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'web');
const read = n => fs.readFileSync(path.join(FIX, n), 'utf8');
process.env.APPPULSE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'apppulse-web-'));
const { db } = await import('../src/db.js');
const { migrateCore } = await import('../src/core/schema.js');
const { runPlatformSync } = await import('../src/core/sync-runner.js');
const { paged, titleKey } = await import('../src/modules/web/util.js');
const src = async n => (await import(`../src/modules/web/sources/${n}.js`));

test('parse: every source gives titled rows with the site as source and a link', async () => {
  const cases = {
    gamedistribution: (await src('gamedistribution')).parse(JSON.parse(read('gamedistribution.json'))),
    freetogame: (await src('freetogame')).parse(JSON.parse(read('freetogame.json'))),
    itch: (await src('itch')).parse(read('itch.xml')),
    gamepix: (await src('gamepix')).parse(JSON.parse(read('gamepix.json'))),
    gamemonetize: (await src('gamemonetize')).parse(JSON.parse(read('gamemonetize.json'))),
        y8: (await src('y8')).parse(read('y8.html')),
  };
  for (const [id, rows] of Object.entries(cases)) {
    assert.ok(rows.length >= 2, `${id}: rows`);
    for (const r of rows) {
      assert.equal(r.source, id);
      assert.ok(r.title && r.id.includes(':') && r.play_url, `${id}: title/id/url of ${JSON.stringify(r.id)}`);
    }
  }
});

test('crazygames: plays, votes, likes and a vote ratio per game; hot order is ranked', async () => {
  const cg = await src('crazygames');
  const [g] = cg.parsePage(read('crazygames.html')).items;
  const r = cg.toRow(g, 3, true);
  assert.equal(r.id, `cg:${g.id}`);
  assert.equal(r.stats.plays[0], Number(g.totalPlays));
  assert.equal(r.stats.rating[0], Math.round(Number(g.totalLikes) / Number(g.totalVotes) * 1000) / 10);
  assert.equal(r.play_url, `https://www.crazygames.com/game/${g.slug}`);
  assert.throws(() => cg.parsePage('<html></html>'), /CrazyGames/);
});

test('gamepix / poki / armor / game-analytics', async () => {
  const px = (await src('gamepix')).parse(JSON.parse(read('gamepix.json')), 96);
  assert.equal(px[0].rank, 97);
  assert.ok(px[0].stats.quality[0] > 0 && px[0].stats.quality[0] <= 100);
  const poki = await src('poki');
  const pk = poki.parseState(read('poki.html'));
  assert.ok(pk.home.length >= 2 && pk.category.length >= 2 && pk.categories[0].url.startsWith('/en/'));
  assert.throws(() => (poki.parseState('<html>')), /Poki/);
  const ag = await src('armorgames');
  const cards = ag.parse(read('armor.html'), 'Action');
  assert.ok(cards.length >= 2 && cards[0].id.startsWith('ag:') && cards[0].stats.plays[1] === 'estimate' && cards[0].stats.rating[0] > 0);
  assert.deepEqual(ag.parseCategories(read('armor.html')), ['/category/mmo-games', '/category/action-games']);
  const ga = await src('game-analytics');
  const rows = ga.toRows(ga.parse(read('game-analytics.html')));
  assert.ok(rows.length >= 6);
  const grow = rows.find(r => r.stats.votes_30d && r.stats.votes);
  assert.ok(grow.stats.votes[0] > 0 && grow.play_url.startsWith('https://game-analytics.ru/'));
  assert.throws(() => ga.parse('<html></html>'), /game-analytics/);
});

test('titleKey merges spellings; paged keeps pages read before a failure and stops on 404', async () => {
  assert.equal(titleKey('Subway Surfers™ (Web)'), 'subway-surfers');
  assert.equal(titleKey('Яндекс'), '');
  let calls = 0;
  const rows = await paged(async n => { calls++; if (n === 3) throw Object.assign(new Error('HTTP 429'), { status: 429 }); return [n]; }, { delayMs: 0, name: 't' });
  assert.deepEqual(rows, [1, 2]);
  await assert.rejects(paged(async () => { throw new Error('first page'); }, { delayMs: 0 }), /first page/);
  assert.deepEqual(await paged(async n => (n > 5 ? [] : [n]), { delayMs: 0, concurrency: 3 }), [1, 2, 3, 4, 5]);
  assert.deepEqual(await paged(async n => [n], { max: 4, delayMs: 0, concurrency: 3 }), [1, 2, 3, 4]);
});

test('migrate is additive on an old table; save merges one game across sites; list and ref', async () => {
  // an old database: web_games without the new columns, holding a row
  db.exec(`CREATE TABLE web_games (id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, developer TEXT, genre TEXT, platform TEXT,
    thumbnail TEXT, play_url TEXT, store_url TEXT, released TEXT, rank INTEGER DEFAULT 999, tags_json TEXT DEFAULT '[]',
    screenshots_json TEXT DEFAULT '[]', description TEXT, mobiles_json TEXT DEFAULT '[]', synced_at TEXT)`);
  db.prepare("INSERT INTO web_games (id, source, title) VALUES ('old:1', 'itch', 'Old Game')").run();
  migrateCore(db);
  const { loadPlatforms, platform } = await import('../src/core/registry.js');
  await loadPlatforms();
  const web = platform('web');
  assert.equal(db.prepare("SELECT title_key FROM web_games WHERE id = 'old:1'").get().title_key, 'old-game', 'old rows get a key');
  web.migrate(db); // twice: no error, no duplicate column

  const one = (id, o) => ({ id, source: 'x', tags: [], screenshots: [], rank: 1, ...o });
  const mk = (id, items) => ({ source: web.sources.find(s => s.id === id), items, metrics: [], error: null, ms: 1 });
  const out = await runPlatformSync({
    ...web,
    sources: [
      { id: 'crazygames', label: 'CrazyGames', short: 'CrazyGames', fetch: async () => [one('cg:1', { source: 'crazygames', title: 'Slope Run', stats: { plays: [900, 'exact'], votes: [10, 'exact'], rating: [80, 'exact'] }, store_url: 'https://cg.test/slope' })] },
      { id: 'poki', label: 'Poki', fetch: async () => [one('pk:1', { source: 'poki', title: 'Slope Run!', rank: 4, ranked: true, store_url: 'https://poki.test/slope' }), one('pk:2', { source: 'poki', title: 'Slope Run', rank: 9 })] },
      { id: 'gamemonetize', label: 'GM', fetch: async () => { throw new Error('429'); } },
    ],
  });
  assert.equal(out.errors, 1);
  const ids = db.prepare("SELECT id FROM games WHERE platform = 'web'").all().map(r => r.id);
  assert.deepEqual(ids, ['slope-run'], 'one shared game for both sites');
  const links = JSON.parse(db.prepare("SELECT extra_json FROM games WHERE id = 'slope-run'").get().extra_json).links;
  assert.deepEqual(links, { crazygames: 'https://cg.test/slope', poki: 'https://poki.test/slope' });
  const m = db.prepare("SELECT source, metric, kind FROM game_metrics WHERE game_id = 'slope-run' ORDER BY source, metric").all().map(r => `${r.source}:${r.metric}:${r.kind}`);
  assert.deepEqual(m, ['crazygames:plays:exact', 'crazygames:rating:exact', 'crazygames:rank:rank', 'crazygames:votes:exact', 'poki:rank:rank'].sort());
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM web_games WHERE title_key = 'slope-run'").get().n, 3, 'web_games keeps every listing');

  const { listWebSite, webRef } = await import('../src/modules/web/repo.js');
  const all = listWebSite(new URLSearchParams('site='), web.sources);
  assert.equal(all.total, 4);
  const cg = listWebSite(new URLSearchParams('site=crazygames&sort=plays'), web.sources);
  assert.deepEqual([cg.total, cg.rows[0].plays, cg.rows[0].rating], [1, 900, 80]);
  assert.equal(listWebSite(new URLSearchParams('site=&q=old'), web.sources).total, 1);
  assert.equal(listWebSite(new URLSearchParams('site=poki&page_size=1&page=2'), web.sources).rows.length, 1);
  assert.deepEqual(all.sites.find(s => s.id === 'crazygames'), { id: 'crazygames', label: 'CrazyGames', name: 'CrazyGames', count: 1 });
  const ref = webRef(web, 'pk:1');
  assert.equal(ref.id, 'slope-run');
  assert.deepEqual(ref.sites.map(s => s.id), ['cg:1', 'pk:1', 'pk:2']);
  assert.deepEqual(webRef(web, 'nope'), { id: null });

  // a crawl cut to under half of the stored rows is merged, not replacing them
  web.sync.save([mk('crazygames', [])]);
  const many = Array.from({ length: 4 }, (_, i) => one(`cg:n${i}`, { source: 'crazygames', title: `Game ${i}` }));
  web.sync.save([mk('crazygames', many)], { platform: web });
  web.sync.save([mk('crazygames', [many[0]])], { platform: web });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM web_games WHERE source = 'crazygames'").get().n, 4);
});

test('game-analytics list pages: yt-playables plays/+30/date, votes columns of Poki-style and Yandex tables', async () => {
  const ga = await src('game-analytics');
  const yt = (await src('yt-playables')).toRows(ga.parseTable(read('ga-yt-playables.html')));
  assert.equal(yt.length, 4);
  assert.equal(yt[0].title, 'Tall Man Run');
  assert.equal(yt[0].id, 'yt:tall-man-run-1489');
  assert.deepEqual(yt[0].stats.plays, [115000000, 'estimate']);
  assert.deepEqual(yt[0].stats.plays_30d, [1636364, 'estimate']);
  assert.equal(yt[0].released, '2024-02-20');
  assert.ok(yt[0].play_url.startsWith('https://www.youtube.com/playables/') && yt[0].store_url.startsWith('https://game-analytics.ru/yt-playables/games/'));
  assert.equal(yt[3].stats.plays_30d, undefined); // '—' cell is a missing value, not 0
  const cg = ga.parseTable(read('ga-list-crazy.html'))[0];
  assert.deepEqual([cg.title, cg.votes, cg.gain, cg.plays], ['Bloxd.io', 8304805, 156452, null]);
  const yg = ga.parseTable(read('ga-list-yg.html'))[0];
  assert.deepEqual([yg.votes, yg.gain, yg.published], [65778, 11, '2018-11-15']);
  assert.throws(() => ga.parseTable('<html></html>'), /game-analytics/);
});
