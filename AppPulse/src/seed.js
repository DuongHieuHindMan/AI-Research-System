import { db, setSetting, COUNTRIES } from './db.js';

function makeMonthly(revBase, dlBase, dailyBase, pattern = 'steady') {
  const now = new Date();
  const fetchedAt = now.toISOString();
  const months = [];
  for (let i = 12; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const t = (12 - i) / 11;
    let factor = 1;
    if (pattern === 'growth') factor = 0.35 + 0.85 * t + Math.sin(i * 1.1) * 0.08;
    else if (pattern === 'launch') factor = i > 5 ? 0 : 0.25 + 0.9 * ((5 - i) / 4);
    else if (pattern === 'decline') factor = 1.45 - 0.65 * t + Math.cos(i) * 0.06;
    else factor = 0.85 + Math.sin(i * 0.9) * 0.16;

    const revenue = revBase > 0 && factor > 0 ? Math.round(revBase * factor) : null;
    const downloads = dlBase > 0 && factor > 0 ? Math.round(dlBase * (factor * 0.95 + 0.1)) : null;
    if (revenue != null || downloads != null) months.push({ month: m, revenue, downloads });
  }
  let daily = null;
  if (dailyBase && dailyBase > 0) {
    const start = new Date(now.getTime() - 120 * 86_400_000);
    const ipd = [];
    for (let i = 0; i < 40; i++) {
      const f = pattern === 'growth' ? 0.5 + 0.7 * (i / 39) : pattern === 'decline' ? 1.3 - 0.5 * (i / 39) : 0.88 + Math.sin(i * 0.5) * 0.18;
      ipd.push(Math.max(100, Math.round(dailyBase * f)));
    }
    daily = { start: start.toLocaleDateString('en-CA'), step: 3, ipd };
  }
  return { fetchedAt, months, daily };
}

function makeDailyPoints(dailyObj) {
  if (!dailyObj?.ipd?.length) return [];
  const baseMs = Date.parse(`${dailyObj.start}T00:00:00Z`);
  return dailyObj.ipd.map((ipd, i) => ({
    date: new Date(baseMs + i * dailyObj.step * 86_400_000).toISOString().slice(0, 10),
    ipd,
  }));
}

function makeAdmob(pubId, owner, peers = []) {
  return {
    pubs: [{ id: pubId, owner }],
    peers,
  };
}

function makeMetaAds(title, active, gpCount, iosCount, reach) {
  return {
    found: true,
    stale: false,
    page: { id: String(10000000 + Math.abs(hashStr(title)) % 89999999), name: title },
    active,
    mine: Math.min(active, gpCount + iosCount),
    sample: Math.min(active, gpCount + iosCount),
    stores: { gp: gpCount, ios: iosCount },
    platforms: ['Facebook', 'Instagram', 'Audience Network'],
    inEu: true,
    audience: {
      reach,
      ads: Math.min(active, 42),
      male: Math.round(reach * 0.52),
      female: Math.round(reach * 0.48),
      ages: {
        '18-24': Math.round(reach * 0.21),
        '25-34': Math.round(reach * 0.34),
        '35-44': Math.round(reach * 0.24),
        '45-54': Math.round(reach * 0.12),
        '55-64': Math.round(reach * 0.06),
        '65+': Math.round(reach * 0.03),
      },
      byCountry: {
        DE: Math.round(reach * 0.22),
        FR: Math.round(reach * 0.18),
        GB: Math.round(reach * 0.16),
        IT: Math.round(reach * 0.11),
        ES: Math.round(reach * 0.10),
        PL: Math.round(reach * 0.07),
        NL: Math.round(reach * 0.06),
        SE: Math.round(reach * 0.04),
        RO: Math.round(reach * 0.03),
        BE: Math.round(reach * 0.03),
      },
    },
    targeting: { countries: ['DE', 'FR', 'GB', 'IT', 'ES'], payers: [title + ' Studio'] },
    ads: [
      { id: `${hashStr(title) % 900000 + 100000}`, start: '2026-11-18', reach: Math.round(reach * 0.24), variants: 4, image: `/media/shot/${slugify(title)}/1.svg`, text: `Play ${title} now! Unlock rewards & compete globally.` },
      { id: `${hashStr(title) % 900000 + 200000}`, start: '2026-12-01', reach: Math.round(reach * 0.19), variants: 2, image: `/media/shot/${slugify(title)}/2.svg`, text: `Can you beat Level 99 in ${title}? Download free today!` },
    ],
  };
}

function makeAppleAds(title, total) {
  return {
    found: true,
    stale: false,
    total,
    sampled: Math.min(total, 120),
    window: { from: '2026-09-15', to: '2026-12-14' },
    first: '2026-09-16',
    last: '2026-12-13',
    countries: [
      { code: 'GB', n: Math.round(total * 0.28) },
      { code: 'DE', n: Math.round(total * 0.22) },
      { code: 'FR', n: Math.round(total * 0.19) },
      { code: 'IT', n: Math.round(total * 0.12) },
      { code: 'ES', n: Math.round(total * 0.11) },
      { code: 'NL', n: Math.round(total * 0.08) },
    ],
    formats: [
      { name: 'Search results', n: Math.round(Math.min(total, 120) * 0.72) },
      { name: 'Search tab', n: Math.round(Math.min(total, 120) * 0.18) },
      { name: 'Product page', n: Math.round(Math.min(total, 120) * 0.10) },
    ],
    ads: [
      { image: `/media/shot/${slugify(title)}/1.svg`, first: '2026-10-01', last: '2026-12-13', placement: 'Search results', countries: ['GB', 'DE', 'FR'] },
      { image: `/media/shot/${slugify(title)}/2.svg`, first: '2026-11-05', last: '2026-12-13', placement: 'Today tab', countries: ['DE', 'IT'] },
    ],
  };
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
}

const GAMES_DATA = [
  {
    title: '王者荣耀', developer: 'Shenzhen Tencent Tianyou Technology Ltd', country: 'cn',
    genre: 'Strategy', tax: { meta: ['Hardcore'], art: ['3D Stylized'], genres: [['Strategy', 'MOBA']] },
    released: '2015-11-26', ios: { id: '989673964', rev: 125000000, dl: 2000000, totalDl: 200000000, totalRev: 14500000000, free: 4, score: 4.5, ratings: 6840000 },
    pattern: 'steady', cjk: 1, countries: ['cn', 'tw', 'hk', 'sg'],
  },
  {
    title: 'Gossip Harbor®: Merge & Story', developer: 'Microfun Limited', country: 'cn',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['2D Cartoon'], genres: [['Puzzle', 'Merge']] },
    released: '2022-07-14', gp: { id: 'com.mergegames.gossipharbor', rev: 43000000, dl: 8000000, daily: 285500, totalDl: 111300000, totalRev: 540000000, free: 12, score: 4.6, ratings: 1420000 },
    ios: { id: '1629255635', rev: 63000000, dl: 2000000, totalDl: 100000000, totalRev: 820000000, free: 9, score: 4.7, ratings: 980000 },
    pattern: 'growth', wave: 0, admobPub: 'pub-4920184729103847', engine: 'Unity', networks: ['AppLovin', 'Meta', 'Unity Ads', 'ironSource'],
  },
  {
    title: 'Royal Match', developer: 'Dream Games', country: 'tr',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Match-3']] },
    released: '2020-07-08', gp: { id: 'com.dreamgames.royalmatch', rev: 30000000, dl: 7000000, daily: 132800, totalDl: 389000000, totalRev: 1850000000, free: 6, score: 4.7, ratings: 7120000 },
    ios: { id: '1482155847', rev: 62000000, dl: 1000000, totalDl: 200000000, totalRev: 2600000000, free: 5, score: 4.8, ratings: 5400000 },
    pattern: 'steady', engine: 'Unity', networks: ['AppLovin', 'Meta', 'Moloco'],
  },
  {
    title: 'Candy Crush Saga', developer: 'King', country: 'se',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['2D Cartoon'], genres: [['Puzzle', 'Match-3']] },
    released: '2012-11-14', gp: { id: 'com.king.candycrushsaga', rev: 37000000, dl: 7000000, daily: 548900, totalDl: 2400000000, totalRev: 7800000000, free: 8, score: 4.6, ratings: 38200000 },
    ios: { id: '553834731', rev: 52000000, dl: 2000000, totalDl: 1000000000, totalRev: 6400000000, free: 11, score: 4.7, ratings: 4850000 },
    pattern: 'steady', engine: 'Proprietary C++', networks: ['Meta', 'TikTok', 'Google Ads'],
  },
  {
    title: 'MONOPOLY GO!', developer: 'Scopely, Inc.', country: 'us',
    genre: 'Party Games', tax: { meta: ['Casual'], art: ['3D Stylized'], genres: [['Party Games', 'Board & Dice']] },
    released: '2023-04-11', gp: { id: 'com.scopely.monopolygo', rev: 36000000, dl: 900000, daily: 31400, totalDl: 133600000, totalRev: 2100000000, free: 15, score: 4.7, ratings: 4910000 },
    ios: { id: '1621328561', rev: 47000000, dl: 1000000, totalDl: 200000000, totalRev: 2950000000, free: 14, score: 4.8, ratings: 3280000 },
    pattern: 'steady', engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'YouTube'],
  },
  {
    title: '和平精英', developer: 'Shenzhen Tencent Tianyou Technology Ltd', country: 'cn',
    genre: 'Shooter', tax: { meta: ['Hardcore'], art: ['3D Realistic'], genres: [['Shooter', 'Battle Royale']] },
    released: '2018-02-09', ios: { id: '1321803705', rev: 75000000, dl: 1000000, totalDl: 200000000, totalRev: 9800000000, free: 7, score: 4.6, ratings: 4100000 },
    pattern: 'steady', cjk: 1, countries: ['cn'],
  },
  {
    title: 'Coin Master', developer: 'Moon Active', country: 'il',
    genre: 'Party Games', tax: { meta: ['Casual'], art: ['2D Cartoon'], genres: [['Party Games', 'Social Casino']] },
    released: '2015-12-15', gp: { id: 'com.moonactive.coinmaster', rev: 46000000, dl: 700000, daily: 28600, totalDl: 351000000, totalRev: 4100000000, free: 24, score: 4.7, ratings: 9120000 },
    ios: { id: '406889139', rev: 25000000, dl: 600000, totalDl: 200000000, totalRev: 2300000000, free: 29, score: 4.7, ratings: 1850000 },
    pattern: 'steady', engine: 'Unity', networks: ['AppLovin', 'ironSource', 'Meta'],
  },
  {
    title: 'Kingshot', developer: 'Century Games Pte. Ltd.', country: 'sg',
    genre: 'Strategy', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Strategy', '4X Strategy']] },
    released: '2025-02-20', beta: '2024-08-15',
    gp: { id: 'com.run.tower.defense', rev: 28000000, dl: 2000000, daily: 47000, totalDl: 63300000, totalRev: 260000000, free: 18, score: 4.6, ratings: 615000 },
    ios: { id: '6739554082', rev: 41000000, dl: 2000000, totalDl: 10000000, totalRev: 340000000, free: 16, score: 4.7, ratings: 412000 },
    pattern: 'growth', signal: 'growth', wave: 1, fresh: 1, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'Unity Ads'],
  },
  {
    title: 'Whiteout Survival', developer: 'Century Games Pte. Ltd.', country: 'sg',
    genre: 'Strategy', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Strategy', '4X Strategy']] },
    released: '2023-02-09',
    gp: { id: 'com.gof.global', rev: 29000000, dl: 2000000, daily: 47700, totalDl: 108600000, totalRev: 1120000000, free: 22, score: 4.5, ratings: 1650000 },
    ios: { id: '6443575749', rev: 39000000, dl: 2000000, totalDl: 100000000, totalRev: 1480000000, free: 19, score: 4.7, ratings: 920000 },
    pattern: 'steady', wave: 1, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'Moloco'],
  },
  {
    title: 'Last War: Survival', developer: 'FirstFun', country: 'hk',
    genre: 'Strategy', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Strategy', '4X Strategy']] },
    released: '2023-08-03',
    gp: { id: 'com.fun.lastwar.gp', rev: 42000000, dl: 3800000, daily: 118000, totalDl: 165000000, totalRev: 1650000000, free: 10, score: 4.6, ratings: 1840000 },
    ios: { id: '6448786147', rev: 51000000, dl: 2400000, totalDl: 98000000, totalRev: 1940000000, free: 8, score: 4.7, ratings: 1120000 },
    pattern: 'growth', wave: 1, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'YouTube'],
  },
  {
    title: 'Block Blast!', developer: 'Hungry Studio', country: 'hk',
    genre: 'Puzzle', tax: { meta: ['Hyper-Casual'], art: ['2D Cartoon'], genres: [['Puzzle', 'Block Puzzle']] },
    released: '2022-09-20',
    gp: { id: 'com.block.juggle', rev: 120000, dl: 28000000, daily: 1120000, totalDl: 612000000, totalRev: 2400000, free: 1, score: 4.6, ratings: 5400000 },
    ios: { id: '1617391485', rev: 95000, dl: 14000000, totalDl: 260000000, totalRev: 1900000, free: 1, score: 4.8, ratings: 2950000 },
    pattern: 'growth', wave: 2, admobPub: 'pub-7839104829104421', engine: 'Cocos', networks: ['AdMob', 'AppLovin', 'ironSource', 'Unity Ads'],
  },
  {
    title: 'Color Block Jam', developer: 'Rollic Games', country: 'tr',
    genre: 'Puzzle', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Block Puzzle']] },
    released: '2026-01-18', beta: '2025-10-02',
    gp: { id: 'com.rollic.colorblockjam', rev: 6800000, dl: 5400000, daily: 184000, totalDl: 42000000, totalRev: 54000000, free: 3, score: 4.6, ratings: 382000 },
    ios: { id: '6738123490', rev: 11200000, dl: 3100000, totalDl: 28000000, totalRev: 88000000, free: 2, score: 4.8, ratings: 294000 },
    pattern: 'growth', signal: 'growth', wave: 2, fresh: 1, freshLatest: 1, admobPub: 'pub-3109482716501122', engine: 'Unity', networks: ['AppLovin', 'Meta', 'ironSource'],
  },
  {
    title: 'Screwdom 3D', developer: 'iKame Games', country: 'vn',
    genre: 'Puzzle', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Sort & Screw']] },
    released: '2026-03-10', beta: '2025-12-01',
    gp: { id: 'com.ikame.screwdom3d', rev: 3400000, dl: 4800000, daily: 162000, totalDl: 36500000, totalRev: 24000000, free: 5, score: 4.5, ratings: 245000 },
    ios: { id: '6740291188', rev: 5600000, dl: 2900000, totalDl: 21000000, totalRev: 41000000, free: 4, score: 4.7, ratings: 198000 },
    pattern: 'growth', signal: 'growth', wave: 2, fresh: 1, admobPub: 'pub-8812039481726354', engine: 'Unity', networks: ['AppLovin', 'AdMob', 'Meta', 'Mintegral'],
  },
  {
    title: 'Wood Screw Jam: Nuts & Bolts', developer: 'ABI Game Studio', country: 'vn',
    genre: 'Puzzle', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Sort & Screw']] },
    released: '2026-09-12', beta: '2026-07-04',
    gp: { id: 'com.abi.woodscrewjam', rev: 420000, dl: 2600000, daily: 92400, totalDl: 9200000, totalRev: 1850000, free: 19, score: 4.5, ratings: 78000 },
    ios: { id: '6745198233', rev: 580000, dl: 1400000, totalDl: 4800000, totalRev: 2400000, free: 21, score: 4.6, ratings: 42000 },
    pattern: 'launch', signal: 'launch', iaa: 1, wave: 2, fresh: 1, freshLatest: 1, admobPub: 'pub-8812039481726354', engine: 'Unity', networks: ['AdMob', 'AppLovin', 'Unity Ads'],
  },
  {
    title: 'Thread Jam: Wool Sort', developer: 'Zego Studio', country: 'vn',
    genre: 'Puzzle', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Sort & Screw']] },
    released: '2026-10-25', beta: '2026-08-20',
    gp: { id: 'com.zego.threadjam', rev: 85000, dl: 1850000, daily: 68200, totalDl: 3900000, totalRev: 210000, free: 28, score: 4.4, ratings: 31000 },
    ios: { id: '6748829104', rev: 110000, dl: 920000, totalDl: 1800000, totalRev: 290000, free: 31, score: 4.6, ratings: 18400 },
    pattern: 'launch', signal: 'launch', iaa: 1, wave: 2, fresh: 1, freshLatest: 1, admobPub: 'pub-8812039481726354', engine: 'Unity', networks: ['AdMob', 'AppLovin', 'ironSource'],
  },
  {
    title: 'Seaside Escape®: Merge & Story', developer: 'Microfun Limited', country: 'cn',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['2D Cartoon'], genres: [['Puzzle', 'Merge']] },
    released: '2023-05-11',
    gp: { id: 'com.microfun.seasideescape', rev: 14500000, dl: 2100000, daily: 71200, totalDl: 48000000, totalRev: 280000000, free: 36, score: 4.6, ratings: 512000 },
    ios: { id: '1664182740', rev: 22000000, dl: 1100000, totalDl: 29000000, totalRev: 390000000, free: 27, score: 4.7, ratings: 310000 },
    pattern: 'steady', wave: 0, admobPub: 'pub-4920184729103847', engine: 'Unity', networks: ['AppLovin', 'Meta', 'Moloco'],
  },
  {
    title: 'Flambé: Merge & Cook', developer: 'Microfun Limited', country: 'cn',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['2D Cartoon'], genres: [['Puzzle', 'Merge']] },
    released: '2026-04-02', beta: '2026-01-12',
    gp: { id: 'com.microfun.flambe', rev: 2900000, dl: 1400000, daily: 49500, totalDl: 8900000, totalRev: 16500000, free: 41, score: 4.6, ratings: 92000 },
    ios: { id: '6741829001', rev: 4100000, dl: 890000, totalDl: 5600000, totalRev: 24000000, free: 35, score: 4.8, ratings: 64000 },
    pattern: 'growth', signal: 'growth', wave: 0, fresh: 1, admobPub: 'pub-4920184729103847', engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok'],
  },
  {
    title: 'Capybara Go!', developer: 'Habby', country: 'sg',
    genre: 'RPG', tax: { meta: ['Hybrid-Casual'], art: ['2D Cartoon'], genres: [['RPG', 'Idle RPG']] },
    released: '2025-10-23', beta: '2025-08-01',
    gp: { id: 'com.habby.capybara', rev: 8400000, dl: 1950000, daily: 64000, totalDl: 32000000, totalRev: 145000000, free: 32, score: 4.6, ratings: 482000 },
    ios: { id: '6596787726', rev: 12100000, dl: 1200000, totalDl: 24000000, totalRev: 215000000, free: 25, score: 4.7, ratings: 390000 },
    pattern: 'steady', signal: 'steady', wave: 3, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok'],
  },
  {
    title: 'Archero 2', developer: 'Habby', country: 'sg',
    genre: 'Action', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Action', 'Brawler']] },
    released: '2026-01-08', beta: '2025-09-28',
    gp: { id: 'com.habby.archero2', rev: 5200000, dl: 1600000, daily: 53000, totalDl: 26000000, totalRev: 78000000, free: 39, score: 4.5, ratings: 318000 },
    ios: { id: '6502820652', rev: 7800000, dl: 1100000, totalDl: 18500000, totalRev: 112000000, free: 30, score: 4.7, ratings: 245000 },
    pattern: 'decline', signal: 'decline', wave: 3, engine: 'Unity', networks: ['AppLovin', 'Meta', 'Unity Ads'],
  },
  {
    title: 'Dark War: Survival', developer: 'Florere Game', country: 'sg',
    genre: 'Strategy', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Strategy', '4X Strategy']] },
    released: '2026-02-14', beta: '2025-11-10',
    gp: { id: 'com.florere.darkwar', rev: 11500000, dl: 2900000, daily: 98500, totalDl: 38000000, totalRev: 96000000, free: 21, score: 4.4, ratings: 274000 },
    ios: { id: '6736918220', rev: 15800000, dl: 1700000, totalDl: 22000000, totalRev: 134000000, free: 17, score: 4.6, ratings: 186000 },
    pattern: 'growth', signal: 'growth', wave: 1, fresh: 1, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'Moloco'],
  },
  {
    title: 'Pocket Champs: 3D Racing', developer: 'Madbox', country: 'fr',
    genre: 'Arcade', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['Arcade', 'Endless Runner']] },
    released: '2022-07-28',
    gp: { id: 'com.madbox.pocketchamps', rev: 1850000, dl: 2400000, daily: 82000, totalDl: 68000000, totalRev: 74000000, free: 48, score: 4.5, ratings: 690000 },
    ios: { id: '1620904253', rev: 2150000, dl: 1300000, totalDl: 34000000, totalRev: 82000000, free: 42, score: 4.7, ratings: 410000 },
    pattern: 'steady', engine: 'Unity', networks: ['AppLovin', 'ironSource', 'Meta'],
  },
  {
    title: 'Brawl Stars', developer: 'Supercell', country: 'fi',
    genre: 'Action', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Action', 'Brawler']] },
    released: '2018-12-12',
    gp: { id: 'com.supercell.brawlstars', rev: 24000000, dl: 6200000, daily: 214000, totalDl: 540000000, totalRev: 2650000000, free: 11, score: 4.6, ratings: 25400000 },
    ios: { id: '1229016807', rev: 31000000, dl: 3900000, totalDl: 295000000, totalRev: 3100000000, free: 10, score: 4.7, ratings: 5120000 },
    pattern: 'steady', engine: 'Proprietary C++', networks: ['YouTube', 'TikTok', 'Meta'],
  },
  {
    title: 'Roblox', developer: 'Roblox Corporation', country: 'us',
    genre: 'Action', tax: { meta: ['Midcore'], art: ['3D Stylized'], genres: [['Action', 'Sandbox']] },
    released: '2014-07-16',
    gp: { id: 'com.roblox.client', rev: 34000000, dl: 15500000, daily: 520000, totalDl: 1150000000, totalRev: 3900000000, free: 2, score: 4.4, ratings: 44100000 },
    ios: { id: '431946152', rev: 79000000, dl: 8400000, totalDl: 680000000, totalRev: 6800000000, free: 2, score: 4.5, ratings: 11200000 },
    pattern: 'steady', engine: 'Roblox Engine', networks: ['YouTube', 'TikTok'],
  },
  {
    title: 'Pizza Ready!', developer: 'Supercent, Inc.', country: 'kr',
    genre: 'Simulation', tax: { meta: ['Hyper-Casual'], art: ['3D Stylized'], genres: [['Simulation', 'Tycoon']] },
    released: '2023-08-24',
    gp: { id: 'io.supercent.pizzaidle', rev: 320000, dl: 9800000, daily: 340000, totalDl: 245000000, totalRev: 9400000, free: 13, score: 4.5, ratings: 1210000 },
    ios: { id: '6449746821', rev: 280000, dl: 3600000, totalDl: 82000000, totalRev: 7800000, free: 15, score: 4.7, ratings: 540000 },
    pattern: 'steady', admobPub: 'pub-6019283746501928', engine: 'Unity', networks: ['AppLovin', 'AdMob', 'ironSource', 'Mintegral'],
  },
  {
    title: 'Burger Please! 2', developer: 'Supercent, Inc.', country: 'kr',
    genre: 'Simulation', tax: { meta: ['Hyper-Casual'], art: ['3D Stylized'], genres: [['Simulation', 'Tycoon']] },
    released: '2026-08-19', beta: '2026-06-10',
    gp: { id: 'io.supercent.burger2', rev: 140000, dl: 4200000, daily: 148000, totalDl: 14200000, totalRev: 480000, free: 26, score: 4.5, ratings: 84000 },
    ios: { id: '6746192011', rev: 160000, dl: 1900000, totalDl: 6800000, totalRev: 540000, free: 24, score: 4.6, ratings: 45000 },
    pattern: 'launch', signal: 'launch', iaa: 1, fresh: 1, admobPub: 'pub-6019283746501928', engine: 'Unity', networks: ['AppLovin', 'AdMob', 'Unity Ads'],
  },
  {
    title: 'Wuthering Waves', developer: 'KURO GAMES', country: 'cn',
    genre: 'RPG', tax: { meta: ['Hardcore'], art: ['Anime'], genres: [['RPG', 'Open World RPG']] },
    released: '2024-05-22',
    gp: { id: 'com.kurogame.wutheringwaves.global', rev: 12800000, dl: 1450000, daily: 49200, totalDl: 42000000, totalRev: 310000000, free: 45, score: 4.5, ratings: 980000 },
    ios: { id: '6475033368', rev: 21500000, dl: 1100000, totalDl: 31000000, totalRev: 495000000, free: 38, score: 4.7, ratings: 615000 },
    pattern: 'steady', cjk: 1, engine: 'Unreal Engine 4', networks: ['YouTube', 'TikTok', 'Meta'],
  },
  {
    title: 'Subway Surfers', developer: 'SYBO Games', country: 'dk',
    genre: 'Arcade', tax: { meta: ['Casual'], art: ['3D Stylized'], genres: [['Arcade', 'Endless Runner']] },
    released: '2012-05-24',
    gp: { id: 'com.kiloo.subwaysurf', rev: 920000, dl: 14800000, daily: 498000, totalDl: 2850000000, totalRev: 210000000, free: 9, score: 4.6, ratings: 42600000 },
    ios: { id: '512939461', rev: 1100000, dl: 5200000, totalDl: 980000000, totalRev: 260000000, free: 12, score: 4.7, ratings: 3400000 },
    pattern: 'steady', engine: 'Unity', networks: ['AppLovin', 'AdMob', 'Meta'],
  },
  {
    title: 'Royal Kingdom', developer: 'Dream Games', country: 'tr',
    genre: 'Puzzle', tax: { meta: ['Casual'], art: ['3D Stylized'], genres: [['Puzzle', 'Match-3']] },
    released: '2025-11-21', beta: '2024-04-18',
    gp: { id: 'com.dreamgames.royalkingdom', rev: 14200000, dl: 3400000, daily: 112000, totalDl: 56000000, totalRev: 182000000, free: 17, score: 4.7, ratings: 540000 },
    ios: { id: '6449432291', rev: 23800000, dl: 2100000, totalDl: 39000000, totalRev: 295000000, free: 13, score: 4.8, ratings: 410000 },
    pattern: 'growth', signal: 'growth', wave: 0, engine: 'Unity', networks: ['AppLovin', 'Meta', 'TikTok', 'Moloco'],
  },
  {
    title: 'Loot Heroes: Survival', developer: 'SayGames Ltd', country: 'cy',
    genre: 'RPG', tax: { meta: ['Hybrid-Casual'], art: ['3D Stylized'], genres: [['RPG', 'Idle RPG']] },
    released: '2026-06-14', beta: '2026-04-01',
    gp: { id: 'com.saygames.lootheroes', rev: 1450000, dl: 2100000, daily: 71000, totalDl: 11500000, totalRev: 7800000, free: 34, score: 4.5, ratings: 112000 },
    ios: { id: '6744102983', rev: 1850000, dl: 1200000, totalDl: 6400000, totalRev: 9400000, free: 31, score: 4.6, ratings: 78000 },
    pattern: 'launch', signal: 'launch', wave: 3, fresh: 1, engine: 'Unity', networks: ['AppLovin', 'Meta', 'Unity Ads'],
  },
  {
    title: 'Pixel Knight Defense', developer: '111%', country: 'kr',
    genre: 'Strategy', tax: { meta: ['Hybrid-Casual'], art: ['Pixel Art'], genres: [['Strategy', 'Tower Defense']] },
    released: '2026-05-09', beta: '2026-03-02',
    gp: { id: 'com.percent.pixelknight', rev: 980000, dl: 940000, daily: 31200, totalDl: 6200000, totalRev: 6800000, free: 52, score: 4.4, ratings: 64000 },
    ios: { id: '6743291009', rev: 1320000, dl: 620000, totalDl: 4100000, totalRev: 8900000, free: 47, score: 4.6, ratings: 48000 },
    pattern: 'decline', signal: 'decline', cjk: 1, wave: 3, engine: 'Unity', networks: ['AppLovin', 'Meta'],
  },
];

const APPS_DATA = [
  {
    title: 'TikTok', developer: 'TikTok Pte. Ltd.', country: 'sg', genre: 'Entertainment',
    released: '2016-09-20',
    gp: { id: 'com.zhiliaoapp.musically', rev: 85000000, dl: 34000000, daily: 1150000, totalDl: 2900000000, totalRev: 6500000000, score: 4.5, ratings: 68000000 },
    ios: { id: '835599320', rev: 195000000, dl: 18000000, totalDl: 1400000000, totalRev: 12500000000, score: 4.8, ratings: 21000000 },
    pattern: 'steady',
  },
  {
    title: 'ChatGPT', developer: 'OpenAI', country: 'us', genre: 'Productivity',
    released: '2023-05-18',
    gp: { id: 'com.openai.chatgpt', rev: 48000000, dl: 29000000, daily: 980000, totalDl: 580000000, totalRev: 740000000, score: 4.8, ratings: 12400000 },
    ios: { id: '6448311069', rev: 118000000, dl: 16500000, totalDl: 390000000, totalRev: 1650000000, score: 4.9, ratings: 8200000 },
    pattern: 'growth',
  },
  {
    title: 'CapCut - Video Editor', developer: 'Bytedance Pte. Ltd.', country: 'sg', genre: 'Photo & Video',
    released: '2020-04-10',
    gp: { id: 'com.lemon.lvoverseas', rev: 21000000, dl: 24000000, daily: 810000, totalDl: 1450000000, totalRev: 480000000, score: 4.4, ratings: 11200000 },
    ios: { id: '1500855883', rev: 34000000, dl: 9800000, totalDl: 620000000, totalRev: 790000000, score: 4.7, ratings: 3900000 },
    pattern: 'steady',
  },
  {
    title: 'DramaBox - Stream Drama Shorts', developer: 'STORYMATRIX', country: 'sg', genre: 'Entertainment',
    released: '2026-02-12', beta: '2025-11-28',
    gp: { id: 'com.storymatrix.drama', rev: 19000000, dl: 8400000, daily: 280000, totalDl: 94000000, totalRev: 210000000, score: 4.5, ratings: 920000 },
    ios: { id: '6445905219', rev: 28000000, dl: 4100000, totalDl: 48000000, totalRev: 320000000, score: 4.7, ratings: 540000 },
    pattern: 'growth', signal: 'launch', wave: 0, fresh: 1,
  },
  {
    title: 'ReelShort - Stream Drama & TV', developer: 'Crazy Maple Studio', country: 'us', genre: 'Entertainment',
    released: '2026-04-08',
    gp: { id: 'com.newleaf.app.android.victor', rev: 14500000, dl: 6200000, daily: 210000, totalDl: 76000000, totalRev: 185000000, score: 4.4, ratings: 680000 },
    ios: { id: '1636235979', rev: 22400000, dl: 3400000, totalDl: 42000000, totalRev: 270000000, score: 4.7, ratings: 490000 },
    pattern: 'growth', signal: 'launch', wave: 0, fresh: 1,
  },
  {
    title: 'Duolingo: Language Lessons', developer: 'Duolingo', country: 'us', genre: 'Education',
    released: '2013-05-29',
    gp: { id: 'com.duolingo', rev: 18000000, dl: 11200000, daily: 375000, totalDl: 720000000, totalRev: 940000000, score: 4.7, ratings: 24800000 },
    ios: { id: '570060128', rev: 41000000, dl: 6800000, totalDl: 410000000, totalRev: 1850000000, score: 4.8, ratings: 6100000 },
    pattern: 'steady',
  },
  {
    title: 'AI Photo Studio Pro', developer: 'PixelCraft Labs', country: 'us', genre: 'Photo & Video',
    released: '2026-08-22',
    gp: { id: 'com.pixelcraft.aiphotostudio', rev: 680000, dl: 3100000, daily: 108000, totalDl: 11200000, totalRev: 2400000, score: 4.5, ratings: 142000 },
    ios: { id: '6745890122', rev: 1240000, dl: 1450000, totalDl: 5400000, totalRev: 4200000, score: 4.7, ratings: 88000 },
    pattern: 'launch', signal: 'launch', iaa: 1, wave: 1, fresh: 1,
  },
  {
    title: 'Canva: AI Photo & Video Editor', developer: 'Canva', country: 'au', genre: 'Design',
    released: '2017-12-06',
    gp: { id: 'com.canva.editor', rev: 12400000, dl: 9400000, daily: 312000, totalDl: 610000000, totalRev: 540000000, score: 4.8, ratings: 18200000 },
    ios: { id: '897446215', rev: 24600000, dl: 4800000, totalDl: 290000000, totalRev: 1020000000, score: 4.9, ratings: 4100000 },
    pattern: 'steady', wave: 1,
  },
];

function makeRankPoints(baseRank, trend = 0) {
  const pts = [];
  const now = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000).toLocaleDateString('en-CA');
    const r = Math.max(1, Math.min(100, Math.round(baseRank + trend * (i / 13) + Math.sin(i * 0.9) * 3)));
    pts.push({ day: d, rank: r });
  }
  return pts;
}

export function seedDatabase(force = false) {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM apps').get().n;
  if (existing > 0 && !force) return false;

  if (force) {
    db.exec(`
      DELETE FROM apps; DELETE FROM pairs; DELETE FROM waves; DELETE FROM linked_groups;
      DELETE FROM minigames; DELETE FROM steam_games; DELETE FROM users; DELETE FROM playlists;
      DELETE FROM favorites; DELETE FROM sync_runs; DELETE FROM credit_log; DELETE FROM visits;
      DELETE FROM telegram_chats; DELETE FROM telegram_log;
    `);
  }

  const nowIso = new Date().toISOString();
  const today = new Date().toLocaleDateString('en-CA');

  const insertApp = db.prepare(`
    INSERT OR REPLACE INTO apps (
      store, id, kind, title, developer, developer_id, publisher_country, genre,
      categories_json, taxonomy_json, tags_json, icon, url, bundle_id, country,
      released, beta, updated, version, score, ratings, ratings_per_day, ratings_method,
      reviews, price, offers_iap, iap_range, ad_supported, content_rating,
      installs, installs_text, downloads_exact, downloads_lifetime, downloads_daily,
      downloads_month, revenue_month, revenue_lifetime, free_rank, free_other_rank, free_other_category,
      monthly_json, detail_json, spy_json, admob_json, apk_json,
      sensortower_json, appmagic_json, enrich_json, meta_ads_json, apple_ads_json,
      countries_json, fresh, fresh_latest, has_this_month, signal_kind, signal_iaa, signal_fresh, wave_index, is_local_cjk
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
  `);

  const insertPair = db.prepare('INSERT OR REPLACE INTO pairs (gp_id, ios_id, status, pair_group) VALUES (?, ?, ?, ?)');

  const admobPeersByPub = {
    'pub-8812039481726354': [
      { store: 'gp', id: 'com.ikame.screwdom3d', developer: 'iKame Games' },
      { store: 'gp', id: 'com.abi.woodscrewjam', developer: 'ABI Game Studio' },
      { store: 'gp', id: 'com.zego.threadjam', developer: 'Zego Studio' },
    ],
    'pub-4920184729103847': [
      { store: 'gp', id: 'com.mergegames.gossipharbor', developer: 'Microfun Limited' },
    ],
  };

  function seedItem(item, kind) {
    const slug = slugify(item.title);
    const icon = `/icon/local/${slug}.svg`;
    const storesList = [];
    if (item.gp) storesList.push(['gp', item.gp]);
    if (item.ios) storesList.push(['ios', item.ios]);

    for (const [store, s] of storesList) {
      const monthly = makeMonthly(s.rev, s.dl, s.daily ?? 0, item.pattern);
      const url = store === 'gp'
        ? `https://play.google.com/store/apps/details?id=${s.id}`
        : `https://apps.apple.com/us/app/id${s.id}`;
      const spy = {
        revenue_month: s.rev,
        downloads_month: s.dl,
        revenue_lifetime: s.totalRev,
        downloads_exact: store === 'gp' ? s.totalDl : null,
        downloads_lifetime: s.totalDl,
        downloads_daily: s.daily ?? null,
        released: item.beta ?? item.released,
        size: store === 'gp' ? 148 + (hashStr(item.title) % 240) : null,
        ads: {
          network: item.networks ?? ['AppLovin', 'Meta'],
          image: { url: `/media/shot/${slug}/3.svg` },
        },
      };
      const detail = {
        sizeBytes: store === 'ios' ? (185 + (hashStr(item.title) % 280)) * 1_048_576 : null,
        screenshots: [
          `/media/shot/${slug}/1.svg`,
          `/media/shot/${slug}/2.svg`,
          `/media/shot/${slug}/3.svg`,
          `/media/shot/${slug}/4.svg`,
        ],
        recentChanges: `• Sự kiện mùa mới với phần thưởng độc quyền\n• Cải thiện hiệu năng và cân bằng gameplay\n• Sửa lỗi nhỏ và tối ưu hóa tải trang`,
        description: `${item.title} do ${item.developer} phát triển là tựa ${kind === 'app' ? 'ứng dụng' : 'game'} thuộc nhóm ${item.genre}.\n\nTrải nghiệm hệ thống màn chơi phong phú, sự kiện hằng tuần và bảng xếp hạng toàn cầu. Dữ liệu theo dõi bao gồm lượt tải, doanh thu ước tính 12 tháng, creative quảng cáo Meta/Apple và đối chiếu đa nền tảng.`,
      };
      const peers = item.admobPub
        ? (admobPeersByPub[item.admobPub] ?? []).filter(p => p.developer !== item.developer)
        : [];
      const admob = item.admobPub ? makeAdmob(item.admobPub, item.developer, peers) : null;
      const apk = store === 'gp' && item.engine ? { engine: item.engine, networks: item.networks ?? [] } : null;
      const st = {
        fetched_at: nowIso,
        revenue: s.rev,
        downloads: s.dl,
        top_countries: item.countries ? item.countries.slice(0, 5) : ['US', 'GB', 'DE', 'JP', 'FR'],
      };
      const am = {
        fetched_at: nowIso,
        revenue: Math.round(s.rev * 0.72),
        downloads: Math.round(s.dl * 0.85),
        first_ad: item.released > '2022-01-01' ? item.released : '2021-11-01',
        tags: item.tax ? { meta: item.tax.meta, genres: item.tax.genres, other: item.tax.art } : { meta: [], genres: [], other: [] },
      };
      const enrich = {
        fetchedAt: nowIso,
        size: store === 'ios' ? `${Math.round((detail.sizeBytes ?? 220000000) / 1048576)} MB` : null,
        iap: store === 'ios' ? [
          { name: 'Starter Pack', price: '$4.99' },
          { name: 'Season Pass', price: '$9.99' },
          { name: 'Mega Gem Bundle', price: '$49.99' },
          { name: 'Royal Chest', price: '$99.99' },
        ] : [],
        charts: store === 'ios' && s.free ? [{ rank: s.free, genre: item.genre, chart: 'Top Free' }] : [],
        events: store === 'ios' ? [{ title: 'Winter Championship', subtitle: 'Giới hạn thời gian', start: '2026-12-01', end: '2026-12-31' }] : [],
        similar: [],
      };
      const metaAds = makeMetaAds(item.title, 180 + (hashStr(item.title) % 620), 28, 16, 420000 + (hashStr(item.title) % 2800000));
      const appleAds = store === 'ios' ? makeAppleAds(item.title, 95 + (hashStr(item.title) % 340)) : null;

      insertApp.run(
        store, s.id, kind, item.title, item.developer, slugify(item.developer), item.country ?? 'us', item.genre,
        JSON.stringify([`GAME_${item.genre.toUpperCase().replace(/[^A-Z]+/g, '_')}`]),
        JSON.stringify(item.tax ?? {}),
        JSON.stringify(item.tax?.art ?? []),
        icon, url, s.id, item.country ?? 'us',
        item.released, item.beta ?? null, '2026-12-10', '2.14.0',
        s.score ?? 4.6, s.ratings ?? 250000, Math.round((s.ratings ?? 100000) / 420), 'spy',
        Math.round((s.ratings ?? 100000) * 0.14), 0, 1, '$0.99 – $99.99', item.iaa ? 1 : 1, '12+',
        s.totalDl, `${Math.floor((s.totalDl ?? 1000000) / 1000000)}M+`, store === 'gp' ? s.totalDl : null, s.totalDl, s.daily ?? null,
        s.dl, s.rev, s.totalRev, s.free ?? null, null, null,
        JSON.stringify(monthly), JSON.stringify(detail), JSON.stringify(spy),
        admob ? JSON.stringify(admob) : null, apk ? JSON.stringify(apk) : null,
        JSON.stringify(st), JSON.stringify(am), JSON.stringify(enrich),
        JSON.stringify(metaAds), appleAds ? JSON.stringify(appleAds) : null,
        JSON.stringify(item.countries ?? COUNTRIES.slice(0, 12)),
        item.fresh ? 1 : 0, item.freshLatest ? 1 : 0, 1,
        item.signal ?? null, item.iaa ? 1 : 0, item.fresh ? 1 : 0, item.wave ?? null, item.cjk ? 1 : 0
      );
    }

    if (item.gp && item.ios) {
      insertPair.run(item.gp.id, item.ios.id, 'paired', 'near');
    }
  }

  for (const g of GAMES_DATA) seedItem(g, 'game');
  for (const a of APPS_DATA) seedItem(a, 'app');

  // Add one candidate pair for Pair Check tool demo
  insertPair.run('com.abi.woodscrewjam', '6748829104', 'candidate', 'near');

  // Seed waves (Chủ đề nổi bật)
  const insertWave = db.prepare('INSERT OR REPLACE INTO waves (wave_index, kind, words_json, developers, downloads_month, revenue_month) VALUES (?, ?, ?, ?, ?, ?)');
  insertWave.run(0, 'game', JSON.stringify(['merge', 'story', 'mystery', 'cook', 'kingdom']), 2, 19890000, 185500000);
  insertWave.run(1, 'game', JSON.stringify(['survival', 'frost', 'war', 'strategy', 'kingdom']), 3, 18800000, 257300000);
  insertWave.run(2, 'game', JSON.stringify(['block', 'screw', 'jam', 'sort', 'color']), 4, 65070000, 28410000);
  insertWave.run(3, 'game', JSON.stringify(['roguelike', 'idle', 'hero', 'defense', 'capybara']), 3, 10710000, 39100000);
  insertWave.run(0, 'app', JSON.stringify(['short drama', 'reel', 'episodes', 'romance']), 2, 22100000, 83900000);
  insertWave.run(1, 'app', JSON.stringify(['ai photo', 'editor', 'enhance', 'template']), 2, 18750000, 38920000);

  // Seed linked_groups (Store liên kết AdMob)
  const insertLinked = db.prepare('INSERT INTO linked_groups (members_json, accounts_json, games_json, revenue_month, downloads_month) VALUES (?, ?, ?, ?, ?)');
  insertLinked.run(
    JSON.stringify([
      { store: 'gp', id: 'com.ikame.screwdom3d', developer: 'iKame Games' },
      { store: 'gp', id: 'com.abi.woodscrewjam', developer: 'ABI Game Studio' },
      { store: 'gp', id: 'com.zego.threadjam', developer: 'Zego Studio' },
    ]),
    JSON.stringify([
      { store: 'gp', id: 'com.ikame.screwdom3d', developer: 'iKame Games', revenue_month: 3400000, downloads_month: 4800000, via: ['pub-8812039481726354'], confirmed: true },
      { store: 'gp', id: 'com.abi.woodscrewjam', developer: 'ABI Game Studio', revenue_month: 420000, downloads_month: 2600000, via: ['pub-8812039481726354'], confirmed: true },
      { store: 'gp', id: 'com.zego.threadjam', developer: 'Zego Studio', revenue_month: 85000, downloads_month: 1850000, via: ['pub-8812039481726354'], confirmed: false },
    ]),
    JSON.stringify([
      { account: 0, store: 'gp', id: 'com.ikame.screwdom3d', title: 'Screwdom 3D', developer: 'iKame Games', icon: '/icon/local/screwdom-3d.svg', downloads_month: 4800000, revenue_month: 3400000 },
      { account: 1, store: 'gp', id: 'com.abi.woodscrewjam', title: 'Wood Screw Jam: Nuts & Bolts', developer: 'ABI Game Studio', icon: '/icon/local/wood-screw-jam-nuts-bolts.svg', downloads_month: 2600000, revenue_month: 420000 },
      { account: 2, store: 'gp', id: 'com.zego.threadjam', title: 'Thread Jam: Wool Sort', developer: 'Zego Studio', icon: '/icon/local/thread-jam-wool-sort.svg', downloads_month: 1850000, revenue_month: 85000 },
    ]),
    3905000, 9250000
  );
  insertLinked.run(
    JSON.stringify([{ store: 'gp', id: 'com.mergegames.gossipharbor', developer: 'Microfun Limited' }]),
    JSON.stringify([
      { store: 'gp', id: 'com.mergegames.gossipharbor', developer: 'Microfun Limited', revenue_month: 60400000, downloads_month: 11500000, via: ['pub-4920184729103847'], confirmed: true },
    ]),
    JSON.stringify([
      { account: 0, store: 'gp', id: 'com.mergegames.gossipharbor', title: 'Gossip Harbor®: Merge & Story', developer: 'Microfun Limited', icon: '/icon/local/gossip-harbor-merge-story.svg', downloads_month: 8000000, revenue_month: 43000000 },
      { account: 0, store: 'gp', id: 'com.microfun.seasideescape', title: 'Seaside Escape®: Merge & Story', developer: 'Microfun Limited', icon: '/icon/local/seaside-escape-merge-story.svg', downloads_month: 2100000, revenue_month: 14500000 },
      { account: 0, store: 'gp', id: 'com.microfun.flambe', title: 'Flambé: Merge & Cook', developer: 'Microfun Limited', icon: '/icon/local/flamb-merge-cook.svg', downloads_month: 1400000, revenue_month: 2900000 },
    ]),
    60400000, 11500000
  );

  // Seed WeChat | Douyin Mini-games
  const insertMini = db.prepare(`
    INSERT OR REPLACE INTO minigames (
      platform, id, name, name_en, publisher, genre, description, icon, first_seen, fresh, rising,
      ranks_json, apk_json, listings_json, lists_json, ios_detail_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const MINI_SEED = [
    {
      platform: 'wx', id: 'wx_wudong', name: '无尽冬日', nameEn: 'Whiteout Survival Mini', publisher: '点点互动', genre: '策略 · SLG',
      desc: 'Tựa game SLG sinh tồn băng giá top 1 doanh thu WeChat Mini Game.', fresh: 0, rising: 0,
      ranks: [{ list: 'bestseller', rank: 1 }, { list: 'popular', rank: 4 }, { list: 'most_played', rank: 3 }],
      apk: { source: 'taptap', url: 'https://www.taptap.cn/', pkg: 'com.gof.cn' },
      listings: [
        { store: 'gp', id: 'com.gof.global', title: 'Whiteout Survival', developer: 'Century Games Pte. Ltd.', icon: '/icon/local/whiteout-survival.svg', released: '2023-02-09', revenue_month: 29000000, downloads_month: 2000000, tracked: true },
        { store: 'ios', id: '6443575749', title: 'Whiteout Survival', developer: 'Century Games Pte. Ltd.', icon: '/icon/local/whiteout-survival.svg', released: '2023-02-09', revenue_month: 39000000, downloads_month: 2000000, tracked: true },
      ],
      bestseller: 1, popular: 4, most_played: 3,
    },
    {
      platform: 'wx', id: 'wx_xiangke', name: '向僵尸开炮', nameEn: 'BangBang Survivor', publisher: '大梦龙途', genre: '割草 · 塔防',
      desc: 'Roguelike thủ thành bắn zombie cực hot trên WeChat.', fresh: 0, rising: 1,
      ranks: [{ list: 'bestseller', rank: 2 }, { list: 'popular', rank: 2 }],
      apk: { source: 'yyb', url: 'https://sj.qq.com/', pkg: 'com.dmlt.zombie' },
      listings: [
        { store: 'ios', id: '6739554082', title: 'Kingshot', developer: 'Century Games Pte. Ltd.', icon: '/icon/local/kingshot.svg', released: '2025-02-20', revenue_month: 41000000, downloads_month: 2000000, tracked: true, byIcon: true },
      ],
      bestseller: 2, popular: 2, most_played: 6,
    },
    {
      platform: 'wx', id: 'wx_xunbao', name: '寻道大千', nameEn: 'Nobody’s Adventure Chop-Chop', publisher: '三七互娱', genre: '放置挂机 · 修仙',
      desc: 'Game tu tiên chặt cây mở rương đứng top dài hạn.', fresh: 0, rising: 0,
      ranks: [{ list: 'bestseller', rank: 3 }, { list: 'most_played', rank: 5 }],
      apk: null, listings: [], bestseller: 3, popular: 9, most_played: 5,
    },
    {
      platform: 'dy', id: 'dy_screw', name: '打螺丝达人', nameEn: 'Screw Master Mini', publisher: 'Ohayoo', genre: '益智 · 收纳整理',
      desc: 'Mini-game tháo ốc vít gây nghiện bùng nổ trên Douyin.', fresh: 1, rising: 1,
      ranks: [{ list: 'popular', rank: 1 }, { list: 'bestseller', rank: 8 }],
      apk: { source: 'taptap', url: 'https://www.taptap.cn/', pkg: 'com.ohayoo.screw' },
      listings: [
        { store: 'gp', id: 'com.ikame.screwdom3d', title: 'Screwdom 3D', developer: 'iKame Games', icon: '/icon/local/screwdom-3d.svg', released: '2026-03-10', revenue_month: 3400000, downloads_month: 4800000, tracked: true },
      ],
      bestseller: 8, popular: 1,
    },
    {
      platform: 'dy', id: 'dy_capy', name: '卡皮巴拉Go!', nameEn: 'Capybara Go! Mini', publisher: 'Habby CN', genre: '角色 · 放置挂机',
      desc: 'Phiên bản mini-game text roguelike Capybara trên Douyin.', fresh: 1, rising: 1,
      ranks: [{ list: 'bestseller', rank: 4 }, { list: 'popular', rank: 3 }],
      apk: null,
      listings: [
        { store: 'gp', id: 'com.habby.capybara', title: 'Capybara Go!', developer: 'Habby', icon: '/icon/local/capybara-go.svg', released: '2025-10-23', revenue_month: 8400000, downloads_month: 1950000, tracked: true },
        { store: 'ios', id: '6596787726', title: 'Capybara Go!', developer: 'Habby', icon: '/icon/local/capybara-go.svg', released: '2025-10-23', revenue_month: 12100000, downloads_month: 1200000, tracked: true },
      ],
      bestseller: 4, popular: 3,
    },
    {
      platform: 'wx', id: 'wx_sheep', name: '抓大鹅', nameEn: 'Catch the Goose 3D', publisher: '蓝飞互娱', genre: '消除 · 益智',
      desc: 'Triple-match 3D cực viral trên WeChat.', fresh: 0, rising: 0,
      ranks: [{ list: 'most_played', rank: 1 }, { list: 'popular', rank: 6 }],
      apk: null, listings: [], bestseller: 14, popular: 6, most_played: 1,
    },
  ];
  for (const m of MINI_SEED) {
    const slug = slugify(m.nameEn);
    const lists = {
      bestseller: { rank: m.bestseller ?? null, change: m.rising ? 24 : 2, fresh: Boolean(m.fresh), streak: 14, best: Math.max(1, (m.bestseller ?? 20) - 2), points: makeRankPoints(m.bestseller ?? 20, m.rising ? 24 : 2) },
      popular: { rank: m.popular ?? null, change: m.rising ? 18 : -1, fresh: Boolean(m.fresh), streak: 12, best: Math.max(1, (m.popular ?? 20) - 1), points: makeRankPoints(m.popular ?? 20, m.rising ? 18 : -1) },
      most_played: { rank: m.most_played ?? null, change: 3, fresh: false, streak: 9, best: Math.max(1, (m.most_played ?? 25) - 2), points: makeRankPoints(m.most_played ?? 25, 3) },
    };
    const iosDetail = m.listings[0] ? {
      id: m.listings[0].id,
      title: m.listings[0].title,
      developer: m.listings[0].developer,
      tracked: true,
      url: `https://apps.apple.com/us/app/id${m.listings[0].id}`,
      screenshots: [`/media/shot/${slug}/1.svg`, `/media/shot/${slug}/2.svg`, `/media/shot/${slug}/3.svg`],
      description: `Bản ứng dụng di động tương ứng với mini-game ${m.name} (${m.nameEn}).`,
    } : null;
    insertMini.run(
      m.platform, m.id, m.name, m.nameEn, m.publisher, m.genre, m.desc, `/icon/local/${slug}.svg`,
      '2026-09-26', m.fresh, m.rising, JSON.stringify(m.ranks), m.apk ? JSON.stringify(m.apk) : null,
      JSON.stringify(m.listings), JSON.stringify(lists), iosDetail ? JSON.stringify(iosDetail) : null
    );
  }

  // Seed Steam games
  const insertSteam = db.prepare(`
    INSERT OR REPLACE INTO steam_games (
      id, title, developer, list_type, capsule, hero, released, price,
      review_summary, review_tone, review_count, tags_json, ccu, owners_est, revenue_est,
      mobiles_json, ranks_json, screenshots_json, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const STEAM_SEED = [
    { id: '2379780', title: 'Balatro', dev: 'LocalThunk', list: 'indie', released: '2024-02-20', price: 14.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 118400, tags: ['Roguelike Deckbuilder', 'Card Game', 'Indie', 'Strategy'], ccu: 28400, owners: 4800000, revenue: 62000000, mobiles: [{ store: 'gp', id: 'com.habby.capybara', title: 'Balatro Mobile' }] },
    { id: '3164500', title: 'Schedule I', dev: 'TVGS', list: 'indie', released: '2026-03-24', price: 19.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 162000, tags: ['Co-op', 'Simulation', 'Indie', 'Open World'], ccu: 145000, owners: 6200000, revenue: 112000000, mobiles: [] },
    { id: '3241660', title: 'R.E.P.O.', dev: 'semiwork', list: 'trending', released: '2026-02-26', price: 9.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 134000, tags: ['Online Co-Op', 'Horror', 'Comedy', 'Indie'], ccu: 112000, owners: 7400000, revenue: 68000000, mobiles: [] },
    { id: '1794680', title: 'Vampire Survivors', dev: 'poncle', list: 'indie', released: '2022-10-20', price: 4.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 245000, tags: ['Action Roguelike', 'Bullet Hell', 'Pixel Graphics', 'Indie'], ccu: 14200, owners: 9800000, revenue: 44000000, mobiles: [{ store: 'gp', id: 'com.habby.archero2', title: 'Vampire Survivors' }] },
    { id: '1942280', title: 'Brotato', dev: 'Blobfish', list: 'indie', released: '2023-06-23', price: 4.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 94200, tags: ['Arena Shooter', 'Action Roguelike', 'Indie'], ccu: 19800, owners: 5400000, revenue: 25000000, mobiles: [] },
    { id: '2358720', title: 'Black Myth: Wukong', dev: 'Game Science', list: 'top', released: '2024-08-20', price: 59.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 842000, tags: ['Action RPG', 'Mythology', 'Souls-like', '3D'], ccu: 84000, owners: 24000000, revenue: 1180000000, mobiles: [] },
    { id: '1623730', title: 'Palworld', dev: 'Pocketpair', list: 'top', released: '2024-01-19', price: 29.99, revSum: 'Very Positive', tone: 'positive', revCount: 318000, tags: ['Open World Survival Craft', 'Multiplayer', 'Creature Collector'], ccu: 62000, owners: 19500000, revenue: 510000000, mobiles: [] },
    { id: '2427700', title: 'Backpack Battles', dev: 'PlayWithFurcifer', list: 'indie', released: '2024-03-08', price: 12.99, revSum: 'Very Positive', tone: 'positive', revCount: 18400, tags: ['Auto Battler', 'Inventory Management', 'Strategy', 'Indie'], ccu: 8400, owners: 1250000, revenue: 14500000, mobiles: [] },
    { id: '413150', title: 'Stardew Valley', dev: 'ConcernedApe', list: 'top', released: '2016-02-26', price: 14.99, revSum: 'Overwhelmingly Positive', tone: 'positive', revCount: 745000, tags: ['Farming Sim', 'Pixel Graphics', 'RPG', 'Co-op'], ccu: 71000, owners: 26000000, revenue: 340000000, mobiles: [] },
    { id: '2195250', title: 'Mecha Arena Frontier', dev: 'Orbit Interactive', list: 'trending', released: '2026-07-11', price: 24.99, revSum: 'Mixed', tone: 'mixed', revCount: 6420, tags: ['Mechs', 'Shooter', 'PvP', '3D'], ccu: 4100, owners: 340000, revenue: 7200000, mobiles: [] },
  ];
  for (const s of STEAM_SEED) {
    const slug = slugify(s.title);
    insertSteam.run(
      s.id, s.title, s.dev, s.list,
      `/media/shot/${slug}/1.svg`, `/media/shot/${slug}/2.svg`,
      s.released, s.price, s.revSum, s.tone, s.revCount,
      JSON.stringify(s.tags), s.ccu, s.owners, s.revenue,
      JSON.stringify(s.mobiles),
      JSON.stringify([
        { country: 'us', chart: 'Top Sellers', rank: 1 + (hashStr(s.title) % 25) },
        { country: 'de', chart: 'Top Sellers', rank: 2 + (hashStr(s.title) % 30) },
        { country: 'jp', chart: 'Top Sellers', rank: 4 + (hashStr(s.title) % 35) },
        { country: 'cn', chart: 'Top Sellers', rank: 1 + (hashStr(s.title) % 20) },
      ]),
      JSON.stringify([`/media/shot/${slug}/1.svg`, `/media/shot/${slug}/2.svg`, `/media/shot/${slug}/3.svg`]),
      `${s.title} (${s.dev}) — game PC/Steam được theo dõi song song về doanh thu ước tính, CCU, xu hướng tag và phiên bản mobile.`
    );
  }

  // Seed users, playlists, favorites
  db.prepare(`
    INSERT OR REPLACE INTO users (email, name, picture, allowed, admin, owner, invited, first_login, last_login, share_token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('owner@apppulse.local', 'Gplay Research Owner', '/icon/local/owner-avatar.svg', 1, 1, 1, 0, nowIso, nowIso, 'demo-share-token-01');
  db.prepare(`
    INSERT OR REPLACE INTO users (email, name, picture, allowed, admin, owner, invited, first_login, last_login, share_token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('analyst@studio.local', 'Game Analyst', '/icon/local/analyst-avatar.svg', 1, 1, 0, 0, nowIso, nowIso, null);

  const pl1 = db.prepare('INSERT INTO playlists (user_email, kind, name, sort_order) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'game', 'Hybrid-Casual Hot', 1);
  const pl2 = db.prepare('INSERT INTO playlists (user_email, kind, name, sort_order) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'game', 'SLG Benchmark', 2);

  db.prepare('INSERT OR REPLACE INTO favorites (user_email, store, app_id, playlist_id) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'gp', 'com.mergegames.gossipharbor', null);
  db.prepare('INSERT OR REPLACE INTO favorites (user_email, store, app_id, playlist_id) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'gp', 'com.rollic.colorblockjam', Number(pl1.lastInsertRowid));
  db.prepare('INSERT OR REPLACE INTO favorites (user_email, store, app_id, playlist_id) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'gp', 'com.ikame.screwdom3d', Number(pl1.lastInsertRowid));
  db.prepare('INSERT OR REPLACE INTO favorites (user_email, store, app_id, playlist_id) VALUES (?, ?, ?, ?)').run('owner@apppulse.local', 'gp', 'com.run.tower.defense', Number(pl2.lastInsertRowid));

  // Sync settings & history
  setSetting('sync', { game: true, app: true, mini: true, steam: true, auto: 'spy' });
  setSetting('credits', { remaining: 48250 });
  setSetting('telegram', { ready: true, kinds: { game: true, app: false, mini: true, steam: false } });

  db.prepare(`
    INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    new Date(Date.now() - 3600_000).toISOString(),
    new Date(Date.now() - 3100_000).toISOString(),
    JSON.stringify({ source: 'spy', kinds: ['game', 'app'], mini: true, steam: true, stores: ['gp', 'ios'], countries: ['us', 'gb', 'jp', 'kr', 'vn'], depth: 200 }),
    JSON.stringify({
      charts: [
        { store: 'gp', country: 'us', ok: 18, failed: 0 },
        { store: 'ios', country: 'us', ok: 18, failed: 0 },
      ],
      details: [{ store: 'gp', ok: 28, asked: 28, failed: 0 }, { store: 'ios', ok: 30, asked: 30, failed: 0 }],
      mini: [
        { platform: 'wx', list: 'bestseller', day: today, rows: 100 },
        { platform: 'dy', list: 'popular', day: today, rows: 100 },
      ],
      steam: { day: today, countries: ['us', 'de', 'jp', 'cn'], lists: 3, charts: 4, apps: 10, errors: [] },
      spy: [
        { store: 'gp', task: 'metrics', apps: 28, asked: 28 },
        { store: 'ios', task: 'metrics', apps: 30, asked: 30 },
        { store: 'gp', task: 'monthly', apps: 28, asked: 28 },
      ],
      credits: { before: 48500, after: 48250 },
    }),
    0, null
  );

  // Credit log
  db.prepare(`
    INSERT INTO credit_log (at, kind, source, admin, subject, store, rows, change, balance, status, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(new Date(Date.now() - 3200_000).toISOString(), 'call', 'sync:metrics', null, 'Batch 28 games', 'gp', 28, -140, 48360, 200, null);
  db.prepare(`
    INSERT INTO credit_log (at, kind, source, admin, subject, store, rows, change, balance, status, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(new Date(Date.now() - 3100_000).toISOString(), 'call', 'sync:monthly', null, 'Batch 28 games', 'gp', 28, -110, 48250, 200, null);

  // Visits & Telegram
  db.prepare(`
    INSERT INTO visits (day, device, ip, country, accounts_json, first_visit, last_seen, hits, last_page, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(today, 'local-dev-01', '127.0.0.1', 'VN', JSON.stringify(['owner@apppulse.local']), nowIso, nowIso, 24, '/', 'Chrome/158.0');

  db.prepare(`
    INSERT OR REPLACE INTO telegram_chats (id, name, username, admin, owner, pending, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('100001', 'Gplay Research Owner', 'apppulse_owner', 1, 1, 0, nowIso);
  db.prepare(`
    INSERT INTO telegram_log (at, username, name, query, result)
    VALUES (?, ?, ?, ?, ?)
  `).run(nowIso, 'apppulse_owner', 'Gplay Research Owner', 'Kingshot', 'Kingshot · $69M/mo · 4M dl/mo');

  return true;
}

if (process.argv.includes('--force')) {
  // Module tables (minigames, steam_games…) are created by the platform registry.
  await (await import('./core/registry.js')).loadPlatforms();
  seedDatabase(true);
  console.log('Reseeded SQLite database successfully.');
}

