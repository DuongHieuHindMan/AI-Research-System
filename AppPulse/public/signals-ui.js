// The Nổi bật tab: the games the latest sync picked out (see src/signals.js), a page at a time through the
// ranking's pager, each row labelled with its group. Rows that came into the list in the last 30 days are marked by an
// amber bar on their left edge. A game on both stores is one row whose figures stay apart: a line per store,
// level with that store's logo in the column before them. The Đã lưu tab and a shared list draw the same table through signalTable.
import { $, compact, esc, icon, isAdmin, money, NIL, relativeAge, rerender, retryImage, STORE_LOGO, STORE_NAME } from './ui.js';
import { t } from './i18n.js';
import { trendCell, trendHead } from './trend.js';

// Each kind's label, in its own colour on the rows.
const KIND_LABELS = { launch: 'Mới có doanh thu', steady: 'Ổn định', growth: 'Tăng trưởng', decline: 'Giảm' };
// The groups the buttons over the table filter by, in their order (SIGNAL_GROUPS in signals.js). IAA is not a kind:
// its chip keeps the ad games out of all four, so it sits last, after Giảm.
export const GROUP_LABELS = { launch: KIND_LABELS.launch, steady: KIND_LABELS.steady, growth: KIND_LABELS.growth, decline: KIND_LABELS.decline, iaa: 'IAA', fresh: 'Mới vào bảng' };
// App nổi bật holds launches alone (the studio's choice, 23/09/2026), so it has no chip for the other three kinds.
export const APP_GROUPS = new Set(['launch', 'iaa', 'fresh']);
// The columns the table sorts by (SIGNAL_SORTS in signals.js), all highest or newest first on the first click.
export const SIGNAL_SORT_KEYS = new Set(['released', 'beta', 'daily', 'revenue_month', 'downloads_month']);
const view = $('#signalsView');
const body = $('#signalsBody');
// The ranking's game cell, handed over by renderSignals so both tables show a game the same way.
let gameCellFn = null;

// An ad game's kind is its downloads' trend, so its launch is not one of revenue, and the row says it is an ad game.
// A saved game the Nổi bật list does not hold (older than 12 months, or under its floor) has no label at all.
export const kindBadge = a => (a.kind ? `<span class="badge signal-state" data-kind="${a.kind}">${esc(a.iaa && a.kind === 'launch' ? 'Mới có lượt tải' : KIND_LABELS[a.kind])}</span>` : '')
  + (a.iaa ? `<span class="badge signal-state" data-kind="iaa" title="${a.app ? 'App quảng cáo: tính theo lượt tải tháng' : 'Game quảng cáo: xu hướng tính theo lượt tải tháng'}">IAA</span>` : '');

// A line per store listing, the same height in every column, so each store's figures sit level with its logo.
export const perStore = (listings, cell) => listings.map(l => `<div class="signal-line">${cell(l)}</div>`).join('');
export const storeLogo = l => `<img src="${STORE_LOGO[l.store]}" alt="${esc(STORE_NAME[l.store])}" title="${esc(STORE_NAME[l.store])}" width="16" height="16">`;
// Each store dates the game its own way, so the column holds a line per store, how long ago it was, the date itself in
// the tooltip (the studio's choice, 21/09/2026).
const age = day => (day ? `<span title="${esc(day)}">${esc(relativeAge(day))}</span>` : NIL);
export const ageCell = l => age(l.released);
export const betaCell = l => age(l.beta);
// The Chủ đề nổi bật theme the game is in, which a click opens that tab at (app.js). A long one breaks after a dot.
export const waveCell = a => (a.wave ? `<button type="button" class="wave-link" data-wave="${a.wave.index}">${esc(a.wave.words.join('\u00a0· '))}</button>` : NIL);

export function rowHtml(a) {
  return `<tr data-href="#app=${a.store}:${encodeURIComponent(a.id)}"${a.fresh ? ' class="is-fresh" title="Mới vào bảng"' : ''}>
    <td class="col-game">${gameCellFn(a)}</td>
    <td class="signal-reason">${kindBadge(a)}</td>
    <td class="signal-extra">${a.genre ? esc(a.genre) : NIL}</td>
    ${showWaves ? `<td class="signal-extra signal-wave">${waveCell(a)}</td>` : ''}
    <td class="signal-stores">${perStore(a.listings, storeLogo)}</td>
    <td class="signal-extra">${perStore(a.listings, betaCell)}</td>
    <td class="signal-extra">${perStore(a.listings, ageCell)}</td>
    <td class="num signal-extra">${perStore(a.listings, l => compact(l.downloads_daily || null))}</td>
    <td class="num signal-extra" data-field="revenue">${perStore(a.listings, l => money(l.revenue_month))}</td>
    <td class="num signal-extra" data-field="downloads">${perStore(a.listings, l => compact(l.downloads_month || null))}</td>
    ${isAdmin ? `<td>${perStore(a.listings, l => trendCell(l.monthly, l))}</td>` : ''}
  </tr>`;
}

/**
 * A column head that sorts. Each list names its sort keys its own way, so the caller hands the order in and reads the
 * keys back off the buttons.
 * @param {{ sort: string|null, dir: 'asc'|'desc' }} order  the column the list goes by; none is its own order
 */
export const sortHead = order => (key, label, cls = '') => {
  const active = key === order.sort;
  const ariaSort = active ? ` aria-sort="${order.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls && ` class="${cls}"`}${ariaSort}><button type="button" class="sort-btn" data-sort="${key}">${esc(label)}${icon(active ? (order.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
};

// Themes are found among games alone, so a table of apps has no Chủ đề column (nor has Tất cả app, see app.js).
let showWaves = true;

/**
 * The table both lists draw: a row a game, a line per store in the store, date and figure columns.
 * @param {object[]} rows @param {(key: string, label: string, cls?: string) => string} head @param {(row: object) => string} gameCell
 * @param {boolean} [apps]  the rows are apps
 */
export function signalTable(rows, head, gameCell, apps = false) {
  gameCellFn = gameCell;
  showWaves = !apps;
  return `<table class="data-table signal-table">
      <thead><tr>
        <th scope="col" class="col-game"><span>${esc(apps ? 'App' : t('game'))}</span></th>
        <th scope="col"><span>Xu hướng</span></th>
        <th scope="col"><span>${esc(t('genre'))}</span></th>
        ${showWaves ? '<th scope="col"><span>Chủ đề</span></th>' : ''}
        <th scope="col" class="signal-stores" aria-label="Cửa hàng"><span></span></th>
        ${head('beta', 'Ngày Beta')}
        ${head('released', t('released'))}
        ${head('daily', t('downloadsDay'), 'num')}
        ${head('revenue_month', t('revenueMonth'), 'num')}
        ${head('downloads_month', t('downloadsMonth'), 'num')}
        ${isAdmin ? `<th scope="col">${trendHead(true)}</th>` : ''}
      </tr></thead>
      <tbody>${rows.map(rowHtml).join('')}</tbody>
    </table>`;
}

/**
 * Draws one page from /api/signals, and the group buttons with each group's count over the whole list. A group with
 * nothing in it cannot be picked, unless it already is.
 * @param {{ day: string|null, counts: Record<string, number>, rows: object[] }} data
 * @param {Set<string>} tags  the groups kept; none keeps every row
 * @param {(row: object) => string} gameCell  the ranking's game cell
 * @param {boolean} searching  the rows answer the search box, which looks past the groups, so the buttons are off
 * @param {{ sort: string|null, dir: 'asc'|'desc' }} order  the column sorted by; none is the list's own order
 * @param {boolean} apps  App nổi bật rather than Game nổi bật
 */
export function renderSignals({ counts, rows }, tags, gameCell, searching, order, apps) {
  // The day of the data is in the header; what another tab wrote here goes.
  $('#resultsSub').textContent = '';
  // Each button has a dot in its group's colour, the colour of its label on the rows.
  rerender($('#signalFilters'), Object.entries(GROUP_LABELS).filter(([tag]) => !apps || APP_GROUPS.has(tag)).map(([tag, label]) => {
    const on = tags.has(tag);
    return `<button type="button" class="chip" data-tag="${tag}" aria-pressed="${on}"${(counts[tag] || on) && !searching ? '' : ' disabled'}>
      <span class="signal-dot" data-kind="${tag}"></span>${esc(label)}<span class="view-count">(${counts[tag].toLocaleString('en-US')})</span></button>`;
  }).join(''), 'data-tag');
  body.innerHTML = rows.length ? signalTable(rows.map(r => ({ ...r, app: apps })), sortHead(order), gameCell, apps)
    : `<p class="signal-empty">${searching ? `Không tìm thấy ${apps ? 'app' : 'game'}` : 'Chưa có tín hiệu'}</p>`;
  body.scrollTop = 0;
}

// Opening a game from a row and a store logo that fails to load, wherever this table is drawn.
export function bindSignalTable(wrap) {
  wrap.addEventListener('click', e => {
    // Links, the star and the sort buttons act on their own; a click anywhere else on a row opens the game.
    if (e.target.closest('a, button')) return;
    const row = e.target.closest('tr[data-href]');
    if (row) location.hash = row.dataset.href;
  });
  wrap.addEventListener('error', e => {
    if (e.target.tagName === 'IMG' && !retryImage(e.target)) e.target.removeAttribute('src');
  }, true);
}
bindSignalTable(view);
