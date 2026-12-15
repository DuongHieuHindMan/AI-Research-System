import { getJson } from '../util.js';

export default {
  id: 'gamedistribution',
  label: 'GameDistribution',
  order: 10,
  async fetch() {
    const amount = 40;
    const arr = await getJson(`https://catalog.api.gamedistribution.com/api/v2.0/rss/All/?collection=All&categories=All&tags=All&subType=all&type=all&mobile=all&rewarded=all&amount=${amount}&page=1&format=json`, 'GameDistribution');
    if (!Array.isArray(arr)) return [];
    return arr.map((g, idx) => {
      const thumb = Array.isArray(g.Asset) ? (g.Asset.find(a => a.includes('512x384')) || g.Asset[0] || '') : '';
      const genres = Array.isArray(g.Category) ? g.Category : g.Category ? [g.Category] : ['HTML5'];
      return {
        id: `gd:${g.Md5 || idx}`,
        source: 'gamedistribution',
        title: String(g.Title || '').trim(),
        developer: g.Company || 'GameDistribution Studio',
        genre: genres[0] || 'Casual',
        platform: g.Mobile ? 'HTML5 · Mobile Web' : 'HTML5 · Browser',
        thumbnail: thumb,
        play_url: g.Url || '',
        store_url: g.Url || '',
        released: null,
        rank: idx + 1,
        tags: Array.isArray(g.Tag) ? g.Tag.slice(0, 6) : [],
        screenshots: Array.isArray(g.Asset) ? g.Asset.slice(0, 4) : [],
        description: String(g.Description || g.Instructions || '').trim(),
      };
    }).filter(x => x.title);
  },
};
