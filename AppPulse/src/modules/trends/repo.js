// Trends queries (moved verbatim from src/db.js listTrends).
import { db } from '../../db.js';

export function listTrends(params) {
  const tab = params.get('tab') === 'google' ? 'google' : 'youtube';
  const geo = (params.get('geo') || '').toUpperCase();
  const category = params.get('category') || '';
  const gamingOnly = params.get('gaming') === '1';
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const sort = params.get('sort') || (tab === 'youtube' ? 'views' : 'traffic');
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';

  const allYt = db.prepare('SELECT * FROM youtube_videos').all();
  const allGg = db.prepare('SELECT * FROM google_trends').all();

  const categories = [...new Set(allYt.map(v => v.category).filter(Boolean))].sort();
  const geos = [...new Set(allGg.map(g => g.geo).filter(Boolean))].sort();
  const counts = {
    youtube: allYt.length,
    google: allGg.length,
    googleGaming: allGg.filter(g => g.is_gaming).length,
  };

  if (tab === 'google') {
    let rows = allGg.map(r => ({
      id: r.id,
      source: r.source,
      geo: r.geo,
      keyword: r.keyword,
      traffic: r.traffic || '',
      traffic_num: r.traffic_num ?? 0,
      is_gaming: Boolean(r.is_gaming),
      rank: r.rank ?? 999,
      picture: r.picture || '',
      news_title: r.news_title || '',
      news_url: r.news_url || '',
      news_source: r.news_source || '',
      published_at: r.published_at || '',
    }));
    if (geo) rows = rows.filter(r => r.geo === geo);
    if (gamingOnly) rows = rows.filter(r => r.is_gaming);
    if (q) rows = rows.filter(r => r.keyword.toLowerCase().includes(q) || r.news_title.toLowerCase().includes(q) || r.news_source.toLowerCase().includes(q));

    const sign = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (sort === 'rank') return (a.rank - b.rank) * (dir === 'asc' ? 1 : -1);
      return ((a.traffic_num ?? 0) - (b.traffic_num ?? 0)) * sign || a.rank - b.rank;
    });
    return { tab, total: rows.length, counts, geos, categories, rows };
  }

  let rows = allYt.map(r => ({
    id: r.id,
    title: r.title,
    channel: r.channel || '',
    category: r.category || '',
    views_text: r.views_text || '',
    views_num: r.views_num ?? 0,
    published_text: r.published_text || '',
    duration: r.duration || '',
    thumbnail: r.thumbnail || '',
    url: r.url || `https://www.youtube.com/watch?v=${r.id}`,
  }));
  if (category) rows = rows.filter(r => r.category === category);
  if (q) rows = rows.filter(r => r.title.toLowerCase().includes(q) || r.channel.toLowerCase().includes(q));

  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title) * sign;
    return ((a.views_num ?? 0) - (b.views_num ?? 0)) * sign;
  });

  return { tab, total: rows.length, counts, geos, categories, rows };
}
