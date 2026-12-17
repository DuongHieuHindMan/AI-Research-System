// Mini-game queries (moved from src/db.js listMinigames and the /api/minigames/:platform/:id handler in server.js).
import { db, parseJson, withAppFigures } from '../../db.js';

export function listMinigames(params, userEmail) {
  const view = params.get('view');
  const rankList = params.get('rank') || 'bestseller';
  const tags = new Set((params.get('tags') ?? '').split(',').filter(Boolean));
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || null;
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';

  const listOrder = [rankList, 'bestseller', 'popular', 'most_played'];
  let rows = db.prepare('SELECT * FROM minigames').all().map(r => {
    const ranks = parseJson(r.ranks_json, []);
    ranks.sort((a, b) => {
      const ia = listOrder.indexOf(a.list);
      const ib = listOrder.indexOf(b.list);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.rank - b.rank;
    });
    return {
      platform: r.platform,
      id: r.id,
      name: r.name,
      nameEn: r.name_en,
      publisher: r.publisher,
      genre: r.genre,
      desc: r.description,
      icon: r.icon,
      first_seen: r.first_seen,
      fresh: Boolean(r.fresh),
      rising: Boolean(r.rising),
      ranks,
      apk: parseJson(r.apk_json, null),
      listings: withAppFigures(parseJson(r.listings_json, [])),
    };
  });

  if (view === 'saved') {
    const favs = new Set(db.prepare('SELECT store, app_id FROM favorites WHERE user_email = ?').all(userEmail ?? '').map(f => `${f.store}:${f.app_id}`));
    rows = rows.filter(r => favs.has(`${r.platform}:${r.id}`) || r.listings.some(l => favs.has(`${l.store}:${l.id}`)));
  }

  const counts = {
    fresh: rows.filter(r => r.fresh).length,
    rising: rows.filter(r => r.rising).length,
  };

  if (q) {
    rows = rows.filter(r =>
      r.name.toLowerCase().includes(q)
      || (r.nameEn ?? '').toLowerCase().includes(q)
      || (r.publisher ?? '').toLowerCase().includes(q)
      || r.listings.some(l => (l.title ?? '').toLowerCase().includes(q) || (l.developer ?? '').toLowerCase().includes(q))
    );
  } else if (tags.size && view !== 'saved') {
    rows = rows.filter(r => (!tags.has('fresh') || r.fresh) && (!tags.has('rising') || r.rising));
  }

  const metricOf = (row, key) => {
    if (!row.listings.length) return -1;
    if (key === 'released') {
      const vals = row.listings.map(l => Date.parse(l.released || '')).filter(Number.isFinite);
      return vals.length ? Math.max(...vals) : -1;
    }
    const sum = row.listings.reduce((s, l) => s + (l[key] ?? 0), 0);
    return sum > 0 ? sum : -1;
  };

  if (sort) {
    const sign = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const va = metricOf(a, sort);
      const vb = metricOf(b, sort);
      if (va < 0 || vb < 0) return (va < 0) - (vb < 0);
      return (va - vb) * sign || (a.platform === 'wx' ? 0 : 1) - (b.platform === 'wx' ? 0 : 1);
    });
  } else {
    rows.sort((a, b) => {
      const ra = a.ranks.find(r => r.list === rankList)?.rank ?? 999;
      const rb = b.ranks.find(r => r.list === rankList)?.rank ?? 999;
      if (ra !== rb) return ra - rb;
      if (a.platform !== b.platform) return a.platform === 'wx' ? -1 : 1;
      return metricOf(b, 'revenue_month') - metricOf(a, 'revenue_month');
    });
  }

  return { day: new Date().toLocaleDateString('en-CA'), total: rows.length, counts, rows };
}

export const getMinigameRow = (platform, id) => db.prepare('SELECT * FROM minigames WHERE platform = ? AND id = ?').get(platform, id);

export function unmatchMinigame(row, store, appId) {
  const listings = parseJson(row.listings_json, []).filter(l => !(l.store === store && l.id === appId));
  db.prepare('INSERT OR IGNORE INTO minigame_unmatches (platform, mini_id, store, app_id) VALUES (?, ?, ?, ?)').run(row.platform, row.id, store, appId);
  db.prepare('UPDATE minigames SET listings_json = ? WHERE platform = ? AND id = ?').run(JSON.stringify(listings), row.platform, row.id);
}
