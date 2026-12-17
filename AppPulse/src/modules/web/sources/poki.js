// Poki: the server-rendered window.INITIAL_STATE of poki.com/en and of each top category page carries the games
// (title, developer, slug, image) as the site's own react-query cache; up to 300 games per category. No per-game
// numbers in the lists. rank = position on the home page (Poki's own ordering); other games rank after it.
// APPPULSE_WEB_POKI_MAX_CATEGORIES caps the category pages. robots.txt disallows only URLs with a query string.
import { getText, knob, row, sleep } from '../util.js';

const BASE = 'https://poki.com';
const IMG = p => `https://img.poki-cdn.com/cdn-cgi/image/quality=78,width=204,height=204,fit=cover,f=auto/${p}`;

/** HTML -> { home, category, categories } from the INITIAL_STATE query cache; throws when the state is gone. */
export function parseState(html) {
  const m = html.match(/window\.INITIAL_STATE = JSON\.parse\(("[\s\S]*?")\);\s*\n/);
  if (!m) throw new Error('Poki: không thấy INITIAL_STATE (cấu trúc đổi?)');
  const queries = JSON.parse(JSON.parse(m[1]))?.api?.queries ?? {};
  const by = name => Object.entries(queries).filter(([k]) => k.startsWith(`${name}(`)).map(([, v]) => v.data).find(Boolean);
  return { home: by('getHomepage')?.games ?? [], category: by('getCategory')?.games ?? [], categories: by('getQuickSearchCategories') ?? [] };
}

const toRow = (g, genre, rank, ranked) => row('poki', {
  id: `pk:${g.id}`,
  title: String(g.title || '').trim(),
  developer: g.developer || '',
  genre,
  platform: `HTML5${g.mobile ? ' · Mobile Web' : ' · Browser'}`,
  thumbnail: g.imageUrl ? IMG(g.imageUrl) : '',
  play_url: `${BASE}/en/g/${g.slug}`,
  store_url: `${BASE}/en/g/${g.slug}`,
  rank, ranked,
  tags: [genre],
});

export default {
  id: 'poki',
  label: 'Poki',
  order: 50,
  timeoutMs: 5 * 60e3,
  async fetch() {
    const home = parseState(await getText(`${BASE}/en`));
    const byId = new Map(home.home.map((g, i) => [g.id, toRow(g, 'Home', i + 1, true)]));
    for (const c of home.categories.slice(0, knob('POKI_MAX_CATEGORIES'))) {
      await sleep(1000);
      const games = parseState(await getText(`${BASE}${c.url}`)).category;
      const genre = String(c.shortTitle || c.title).replace(/ Games$/, '');
      for (const g of games) {
        const had = byId.get(g.id);
        if (had) { if (!had.tags.includes(genre)) had.tags.push(genre); if (had.genre === 'Home') had.genre = genre; } else byId.set(g.id, toRow(g, genre, home.home.length + byId.size + 1, false));
      }
    }
    return [...byId.values()].filter(g => g.title);
  },
};
