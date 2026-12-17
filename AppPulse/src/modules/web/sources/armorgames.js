// Armor Games: category listings (/category/<slug>-games?page=N); each card has a 0-100 rating and a rounded play count
// ("8K", so kind 'estimate'). Crawl-delay: 2 s is honoured. All categories listed on the site, each until a page adds
// nothing new. APPPULSE_WEB_ARMOR_MAX_PAGES caps pages per category. robots.txt disallows /search, /user/, /ranking.
import { decodeXml, getText, knob, row, sleep } from '../util.js';

const BASE = 'https://armorgames.com';
const num = s => { const m = String(s).trim().match(/^([\d.]+)\s*([KM]?)/i); return m ? Math.round(Number(m[1]) * ({ K: 1e3, M: 1e6 }[m[2].toUpperCase()] ?? 1)) : null; };

export function parseCategories(html) {
  return [...new Set([...html.matchAll(/href="(\/category\/[a-z0-9-]+-games)"/g)].map(m => m[1]))];
}

export function parse(html, genre = 'Game', offset = 0) {
  const cards = [...html.matchAll(/<a href="(\/[a-z0-9-]+-game\/(\d+))"[^>]*>([\s\S]*?)<\/a>/g)];
  if (!cards.length && !/games-list/.test(html)) throw new Error('Armor Games: không thấy danh sách game (cấu trúc đổi?)');
  return cards.map((m, idx) => {
    const body = m[3];
    const title = decodeXml(body.match(/<div class="title">([^<]*)/)?.[1]).trim();
    const img = body.match(/<img src="([^"]+)"/)?.[1] ?? '';
    const rating = Number(body.match(/<td class="rating[^>]*>\s*([\d.]+)/)?.[1]);
    const plays = num(body.match(/<td class="plays[^>]*>(?:\s*<i[^>]*><\/i>)?\s*([^<]+)/)?.[1] ?? '');
    const stats = {};
    if (Number.isFinite(rating)) stats.rating = [rating, 'exact'];
    if (plays != null) stats.plays = [plays, 'estimate'];
    return row('armorgames', {
      id: `ag:${m[2]}`, title, genre, thumbnail: img, play_url: BASE + m[1], store_url: BASE + m[1],
      rank: offset + idx + 1, ranked: false, tags: [genre], screenshots: img ? [img] : [], stats,
    });
  }).filter(x => x.title);
}

const nice = slug => slug.replace(/^\/category\//, '').replace(/-games$/, '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export default {
  id: 'armorgames',
  label: 'Armor Games',
  order: 90,
  timeoutMs: 30 * 60e3,
  async fetch() {
    const cats = parseCategories(await getText(`${BASE}/category/action-games`));
    if (!cats.length) throw new Error('Armor Games: không có danh mục');
    const byId = new Map();
    for (const c of cats) {
      for (let page = 1; page <= knob('ARMOR_MAX_PAGES'); page++) {
        await sleep(2000);
        const rows = parse(await getText(`${BASE}${c}?page=${page}`), nice(c), (page - 1) * 40);
        const fresh = rows.filter(g => !byId.has(g.id));
        for (const g of fresh) byId.set(g.id, g);
        if (!fresh.length) break;
      }
    }
    return [...byId.values()];
  },
};
