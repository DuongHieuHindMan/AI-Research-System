// PlayStation.Blog "PlayStation Store: <month>'s top downloads": Sony's own monthly rank lists (PS5, PS4, PS VR2,
// free-to-play; US/Canada and EU). Ranks only, no download counts. The article is found through the blog's sitemap:
// robots.txt disallows /tag/, /category/, /search/ and /page/ (not requested) and asks for Crawl-delay: 5, kept here.
// 2 requests in the weeks after an article appears, at most 4 once it has left the "recent" sitemap.
import { collector } from '../../../lib/collector.js';
import { getText, sleep, stripTags, titleKey } from '../util.js';

const SITE = 'https://blog.playstation.com';
const CRAWL_DELAY_MS = 5000;
const SECTION = [[/Free/i, 'f2p'], [/PS5/i, 'ps5'], [/PS4/i, 'ps4'], [/VR2/i, 'psvr2']]; // 'Free to Play (PS5 + PS4)' is f2p: tested first
const REGION = [[/US/i, 'us'], [/EU/i, 'eu']];
const pick = (table, s) => table.find(([re]) => re.test(s))?.[1];

/** Newest top-downloads article in a sitemap, or undefined ([Asia] editions use another slug and are left out). */
export const findArticle = xml => [...xml.matchAll(/<loc>([^<]+\/\d{4}\/\d{2}\/\d{2}\/playstation-store-[a-z]+-\d{4}s-top-downloads\/)<\/loc>/g)].map(m => m[1]).sort().at(-1);

/** Article HTML -> { month: 'November 2026', lists: [{ metric: 'rank_psstore_ps5_us', titles: [...] }] }; throws when the tables are gone. */
export function parse(html) {
  const lists = [];
  for (const m of html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>\s*<figure[^>]*>\s*<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const section = pick(SECTION, stripTags(m[1]));
    const regions = [...m[2].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(t => pick(REGION, stripTags(t[1])));
    const rows = [...m[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(r => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(t => stripTags(t[1]))).filter(r => r.length);
    if (!section) continue;
    regions.forEach((region, i) => { if (region) lists.push({ metric: `rank_psstore_${section}_${region}`, titles: rows.map(r => r[i]).filter(Boolean) }); });
  }
  if (!lists.some(l => l.metric === 'rank_psstore_ps5_us' && l.titles.length >= 10)) throw new Error('PlayStation.Blog: không đọc được bảng top download PS5 (cấu trúc bài viết đổi?)');
  return { month: stripTags(html.match(/<title>([^<]*)<\/title>/)?.[1]).match(/Store: (.+?)[’']s top downloads/i)?.[1] ?? null, lists };
}

export default {
  id: 'psblog', label: 'PlayStation.Blog (top download tháng)', order: 70, timeoutMs: 60000, shared: true,
  async fetch() {
    const year = new Date().getFullYear();
    let url;
    for (const name of ['recent', year, year - 1]) {
      if (name !== 'recent') await sleep(CRAWL_DELAY_MS);
      url = findArticle(await getText(`${SITE}/wp-sitemap-posts-${name}.xml`));
      if (url) break;
    }
    if (!url) throw new Error('PlayStation.Blog: không tìm thấy bài top download trong sitemap');
    await sleep(CRAWL_DELAY_MS);
    const { month, lists } = parse(await getText(url));
    const c = collector();
    for (const { metric, titles } of lists) {
      titles.forEach((title, i) => {
        const id = titleKey(title);
        if (!id) return;
        c.item({ id, title, extra: { links: { psblog: url }, asof: { psblog: month }, platforms: { ps: true } } });
        c.add(id, metric, i + 1, 'rank');
      });
    }
    return c.done();
  },
};
