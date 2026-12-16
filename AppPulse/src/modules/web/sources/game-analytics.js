// game-analytics.ru home page: three tables per portal (Yandex Games, Poki, CrazyGames): fastest-growing games (total
// votes + 30-day gain), 30-day breakouts (votes before -> after) and new games. ~10 games per table, ~60 per sync.
// Plus the per-portal list pages (/poki, /crazy-games, /yg/games; 25 games/page, ?page=N) up to APPPULSE_WEB_GA_MAX_PAGES (default 8)
// pages each. Votes are the portal's own rating counts. robots.txt: group `*` = Crawl-delay 10 and no Disallow (the ?page= /
// sortField= bans are for Googlebot/Yandex/bing groups), so every request goes through gaGet: one per 10 s, shared with yt-playables.js.
import { decodeXml, getText, knob, paged, row, sleep } from '../util.js';

const URL_ = 'https://game-analytics.ru/';
const PORTAL = { 'Яндекс Игры': 'Yandex Games', Poki: 'Poki', CrazyGames: 'CrazyGames' };
const LISTS = [['Yandex Games', 'yg/games'], ['Poki', 'poki'], ['CrazyGames', 'crazy-games']];
let chain = Promise.resolve();
/** getText of a game-analytics.ru URL, at most one request per 10 s over the whole process (robots Crawl-delay). */
export function gaGet(url) {
  const p = chain.then(() => getText(url));
  chain = p.catch(() => {}).then(() => sleep(10000));
  return p;
}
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

/** '2024-02-20 00:00:00' (yt, poki, crazy) or '15.11.2018 16:21:27' (yg) -> '2024-02-20'; null when neither. */
const isoDay = d => d?.match(/^(\d{4})-(\d\d)-(\d\d)/)?.slice(1).join('-') ?? d?.match(/^(\d\d)\.(\d\d)\.(\d{4})/)?.slice(1).reverse().join('-') ?? null;

/**
 * A list page (/poki, /yt-playables, ...) -> [{ rank, title, developer, url, play, icon, plays, votes, gain, published }].
 * Columns are found by header: Запуски = plays, Оценки / Всего оценок = votes, +30 дней = gain, Опубликована = date (its
 * `title` holds the exact 'YYYY-MM-DD hh:mm:ss', the visible '2 г. назад' is not used). A '—' cell is null. Throws when no row is found.
 */
export function parseTable(html) {
  const heads = text(html.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? '').replace(/^#\s*Игра\s*/, '').split(/\s+(?=Запуски|Оценки|Всего оценок|\+30 дней|Опубликована|Рейтинг|RU\b|EN\b)/);
  const out = [];
  for (const tr of html.match(/<tr>\s*<td class="rd-num rd-td-num">[\s\S]*?<\/tr>/g) ?? []) {
    const name = tr.match(/class="rd-game__name" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!name) continue;
    const cells = tr.slice(tr.indexOf('</td>', tr.indexOf('rd-td-game'))).split(/<td /).slice(1); // the cells after the game cell
    const g = {
      rank: int(tr.match(/rd-td-num">\s*(\d+)/)?.[1]), title: decodeXml(name[2]), url: new URL(name[1], URL_).href,
      developer: decodeXml(tr.match(/class="rd-game__dev">([\s\S]*?)<\/span>/)?.[1]),
      play: tr.match(/class="rd-game__icon[^>]*?href="([^"]+)"/)?.[1] ?? '', icon: tr.match(/data-rd-icon="([^"]+)"/)?.[1] ?? '',
      plays: null, votes: null, gain: null, published: null,
    };
    cells.forEach((c, i) => {
      const h = heads[i] ?? '', n = c.match(/rd-num-strong">([^<]+)</)?.[1];
      const v = n && /\d/.test(n) ? int(n) : null;
      if (/Запуски/.test(h)) g.plays = v;
      else if (/оценок|Оценки/.test(h)) g.votes = v;
      else if (/\+30/.test(h)) g.gain = v;
      else if (/Опубликована/.test(h)) g.published = isoDay(c.match(/title="([\d.: -]+)"/)?.[1]);
    });
    out.push(g);
  }
  if (!out.length) throw new Error('game-analytics.ru: không đọc được bảng danh sách (cấu trúc đổi?)');
  return out;
}

/** Pages 1..max of one list path ('poki', 'yt-playables'); a failure after page 1 keeps the pages read. */
export const readList = (path, max) => paged(n => gaGet(`${URL_}${path}${n > 1 ? `?page=${n}` : ''}`).then(parseTable),
  { max, delayMs: 0, name: 'game-analytics' });

export function toRows(parsed) {
  const by = new Map();
  for (const g of parsed) {
    const id = `ga:${g.portal.split(' ')[0].toLowerCase()}:${g.url.split('/').pop()}`;
    const had = by.get(id);
    const stats = { ...had?.stats };
    if (g.votes != null) stats.votes = [g.votes, 'exact'];
    if (g.gain != null) stats.votes_30d = [g.gain, 'exact'];
    const list = g.section === 'Список'; // list page: its rank (by votes) fills in only when the home page did not rank the game
    by.set(id, row('game-analytics', {
      ...had, id, title: g.title, developer: g.developer, genre: g.portal, platform: `Thống kê · ${g.portal}`, thumbnail: g.icon,
      play_url: g.url, store_url: g.url, stats,
      rank: had?.ranked ? had.rank : list ? g.rank : had?.rank ?? (g.section.startsWith('Быстро') ? g.rank : 999), ranked: had?.ranked || list || g.section.startsWith('Быстро'),
      released: g.published ?? had?.released ?? null,
      tags: [...new Set([...(had?.tags ?? []), list ? 'Bảng xếp hạng' : g.section === 'Новинки' ? 'Mới' : g.section.startsWith('Быстро') ? 'Tăng nhanh' : 'Đột phá 30 ngày'])],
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
  timeoutMs: 20 * 60e3, // 10 s between requests, shared with yt-playables
  async fetch() {
    const parsed = parse(await gaGet(URL_));
    for (const [portal, path] of LISTS) parsed.push(...(await readList(path, knob('GA_MAX_PAGES', 8))).map(g => ({ ...g, portal, section: 'Список' })));
    return toRows(parsed);
  },
};
