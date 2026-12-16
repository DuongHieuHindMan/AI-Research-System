// A game's store versions, drawn the same way in every table that finds one (WeChat · Douyin, Steam, Web Games,
// 16/12/2026): the app with its store logos, then a line per store in the store tabs' figure columns — Ngày phát hành,
// Tổng lượt tải, Lượt tải ngày, Doanh thu tháng, Lượt tải tháng. The server fills the figures (withAppFigures in db.js).
import { ageCell, perStore, storeLogo } from './signals-ui.js';
import { compact, copyName, esc, iconUrl, metric, money, NIL, safeUrl, STORE_LOGO, STORE_NAME } from './ui.js';
import { t } from './i18n.js';

// The paid source's count when there is one, else the store's (exact for Google Play); Google Play's wording in the
// tooltip, as Tổng lượt tải on the store tabs.
export const installsCell = l => {
  const total = l.installs_total;
  if (total == null) return NIL;
  return `<span title="${esc([l.installs_text, total.toLocaleString('en-US')].filter(Boolean).join(' · '))}">${compact(total)}</span>`;
};
// An untracked Google Play app's daily figure is its average since release, marked with "~".
export const dailyCell = l => metric(l.downloads_daily || null, l.daily_method ?? undefined);
export const revenueCell = l => money(l.revenue_month);
export const downloadsCell = l => compact(l.downloads_month || null);

// The first version's name with a logo per store. A tracked one opens its own panel, else its store page.
export function appCell(listings) {
  const [main] = listings;
  const url = safeUrl(main.url);
  const title = esc(main.title);
  const link = main.tracked ? `<a class="game-title" href="#app=${main.store}:${encodeURIComponent(main.id)}" title="${title}">${title}</a>`
    : url ? `<a class="game-title" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${title}">${title}</a>`
      : `<span class="game-title" title="${title}">${title}</span>`;
  const dev = main.tracked ? `<a class="dev" href="#dev=${main.store}:${encodeURIComponent(main.id)}" title="Xem các game của nhà phát hành">${esc(main.developer ?? '')}</a>`
    : `<span class="dev" title="${esc(main.developer ?? '')}">${esc(main.developer ?? '')}</span>`;
  const logos = listings.map(l => `<img class="game-store" src="${STORE_LOGO[l.store]}" alt="${STORE_NAME[l.store]}" title="${STORE_NAME[l.store]}" width="14" height="14">`).join('');
  return `<div class="game">
    ${main.icon ? `<img class="game-icon" src="${esc(iconUrl(main.icon, 72))}" alt="" width="36" height="36" loading="lazy" decoding="async">` : ''}
    <div class="game-text">
      <div class="game-head">${logos}${link}${copyName(main.title)}</div>
      <div class="game-sub">${dev}</div>
    </div>
  </div>`;
}

// The figure headers on two lines, so a table that gains them stays narrow.
const HEADS = [
  ['released', t('released'), ''],
  ['installs_total', 'Tổng\nlượt tải', 'num'],
  ['downloads_daily', 'Lượt tải\nngày', 'num'],
  ['revenue_month', 'Doanh thu\ntháng', 'num'],
  ['downloads_month', 'Lượt tải\ntháng', 'num'],
];

/**
 * The header cells of the versions' columns. @param {(key: string, label: string, cls?: string) => string} [sorted]
 * draws a sortable header (WeChat · Douyin's); without it the headers are plain.
 */
export function versionHeads(sorted) {
  const plain = (key, label, cls = '') => `<th scope="col" class="${cls}"><span>${esc(label)}</span></th>`;
  const th = sorted ?? plain;
  return `<th scope="col" class="mini-ios"><span>Bản app</span></th><th scope="col" class="signal-stores" aria-label="Cửa hàng"><span></span></th>
    ${HEADS.map(([key, label, cls]) => th(key, label, `${cls} mini-2line`.trim())).join('')}`;
}

/** The row cells under versionHeads; no version leaves every one empty. @param {(l: object) => string} [logo] */
export function versionCells(listings, logo = storeLogo) {
  const lines = cell => (listings?.length ? perStore(listings, cell) : NIL);
  return `<td class="mini-ios signal-extra">${listings?.length ? appCell(listings) : NIL}</td>
    <td class="signal-stores signal-extra">${lines(logo)}</td>
    <td class="signal-extra">${lines(ageCell)}</td>
    <td class="num signal-extra">${lines(installsCell)}</td>
    <td class="num signal-extra">${lines(dailyCell)}</td>
    <td class="num signal-extra" data-field="revenue">${lines(revenueCell)}</td>
    <td class="num signal-extra" data-field="downloads">${lines(downloadsCell)}</td>`;
}
