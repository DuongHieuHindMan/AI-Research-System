// game-analytics.ru home page: three tables per portal (Yandex Games, Poki, CrazyGames): fastest-growing games (total
// votes + 30-day gain), 30-day breakouts (votes before -> after) and new games. ~10 games per table, ~60 per sync.
// Votes are the portal's own rating counts. robots.txt: Crawl-delay 10 (one request per sync); no disallow for the home page.
import { getText, row } from '../util.js';

const URL_ = 'https://game-analytics.ru/';
const PORTAL = { 'Яндекс Игры': 'Yandex Games', Poki: 'Poki', CrazyGames: 'CrazyGames' };
const int = s => Number(String(s).replace(/[^\d-]/g, '')) || 0;
const text = h => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Home page HTML -> [{ section, portal, rank, title, developer, url, icon, votes, gain }]; throws when no table is found. */
export function parse(html) {
  const out = [];
  for (const sec of html.split('<section class="rd-section">').slice(1)) {
    const section = text(sec.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1]);
    for (const col of sec.split('<section class="rd-col">').slice(1)) {
      const portal = PORTAL[text(col.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1])];
      const head = text(col.match(/<thead[^>]*>[\s\S]*?<\/thead>/)?.[0] ?? '');
      for (const tr of col.match(/<tr role="row">[\s\S]*?<\/tr>/g) ?? []) {
        const href = tr.match(/class="rd-game__name" href="([^"]+)"/)?.[1];
        if (!href || !portal) continue;
        const url = new URL(href, URL_).href;
        const cells = [...tr.matchAll(/<td[^>]*class="[^"]*(rd-w-votes|rd-w-delta)[^"]*"[^>]*>([\s\S]*?)<\/td>/g)];
        const spans = i => [...(cells[i]?.[2] ?? '').matchAll(/<span(?![^>]*rd-cell-label)[^>]*>([^<]+)<\/span>/g)].filter(s => /\d/.test(s[1])).map(s => int(s[1]));
        const first = spans(0), second = spans(1);
        // "Оценки" + "+30 дней": total votes and gain; "Было → стало": before, after (gain = after - before); "Опубликовано": no numbers
        let votes = null, gain = null;
        if (/Оценки/.test(head)) [votes, gain] = [first[0], second[0]];
        else if (/Было/.test(head)) [votes, gain] = [first[1], first[1] - first[0]];
        out.push({
          section, portal, rank: int(tr.match(/rd-td-num[^>]*>\s*(\d+)/)?.[1]), url,
          title: text(tr.match(/class="rd-game__name"[^>]*>([\s\S]*?)<\/a>/)?.[1]),
          developer: text(tr.match(/class="rd-game__dev">([\s\S]*?)<\/span>/)?.[1]),
          icon: tr.match(/data-rd-icon="([^"]+)"/)?.[1] ?? '', votes, gain,
        });
      }
    }
  }
  if (!out.length) throw new Error('game-analytics.ru: không đọc được bảng nào (cấu trúc đổi?)');
  return out;
}

export function toRows(parsed) {
  const by = new Map();
  for (const g of parsed) {
    const id = `ga:${g.portal.split(' ')[0].toLowerCase()}:${g.url.split('/').pop()}`;
    const had = by.get(id);
    const stats = { ...had?.stats };
    if (g.votes != null) stats.votes = [g.votes, 'exact'];
    if (g.gain != null) stats.votes_30d = [g.gain, 'exact'];
    by.set(id, row('game-analytics', {
      ...had, id, title: g.title, developer: g.developer, genre: g.portal, platform: `Thống kê · ${g.portal}`, thumbnail: g.icon,
      play_url: g.url, store_url: g.url, stats,
      rank: had?.rank ?? (g.section.startsWith('Быстро') ? g.rank : 999), ranked: had?.ranked || g.section.startsWith('Быстро'),
      tags: [...new Set([...(had?.tags ?? []), g.section === 'Новинки' ? 'Mới' : g.section.startsWith('Быстро') ? 'Tăng nhanh' : 'Đột phá 30 ngày'])],
      screenshots: g.icon ? [g.icon] : [],
    }));
  }
  return [...by.values()];
}

export default {
  id: 'game-analytics',
  label: 'game-analytics.ru (Yandex · Poki · CrazyGames)',
  short: 'game-analytics.ru',
  order: 100,
  fetch: async () => toRows(parse(await getText(URL_))),
};
