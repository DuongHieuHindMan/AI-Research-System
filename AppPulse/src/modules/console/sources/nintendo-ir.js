// Nintendo IR "Top Selling Title Sales Units": life-to-date worldwide units (packaged + download) of Nintendo's own
// best sellers on Switch 2 and Switch, updated each quarter. Official figures, so kind 'exact'; first-party titles only.
// 2 requests. robots.txt of nintendo.co.jp allows /ir/.
import { collector } from '../../../lib/collector.js';
import { getText, stripTags, titleKey } from '../util.js';

const BASE = 'https://www.nintendo.co.jp/ir/en/finance/software/';
const PAGES = ['index.html', 'switch.html']; // Switch 2, Switch

/** One IR page -> { asOf: 'September 30, 2026', rows: [{ title, units }] }; throws when the list is gone. */
export function parse(html) {
  const rows = [...html.matchAll(/<p class="sales_title">([\s\S]*?)<\/p>\s*<p class="sales_value"><span>([\d.]+)<\/span>\s*million/g)]
    .map(m => ({ title: stripTags(m[1]), units: Math.round(Number(m[2]) * 1e6) }));
  if (!rows.length) throw new Error('Nintendo IR: không đọc được danh sách số bán (cấu trúc trang đổi?)');
  return { asOf: html.match(/As of ([^)<]+?)\s*\)/)?.[1] ?? null, rows };
}

export default {
  id: 'nintendo-ir', label: 'Nintendo IR (số bán công bố)', order: 50, shared: true,
  async fetch() {
    const c = collector();
    for (const page of PAGES) {
      const { asOf, rows } = parse(await getText(BASE + page));
      for (const r of rows) {
        const id = titleKey(r.title);
        c.item({ id, title: r.title, extra: { links: { 'nintendo-ir': BASE + page }, asof: { 'nintendo-ir': asOf }, platforms: { switch: true } } });
        c.add(id, 'units_sold', r.units, 'exact');
      }
    }
    return c.done();
  },
};
