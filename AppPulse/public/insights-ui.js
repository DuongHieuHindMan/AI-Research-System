// The Chủ đề nổi bật and Store liên kết tabs: readings of the games (and for Chủ đề nổi bật the apps) already stored
// (src/waves.js, src/linked-accounts.js), each one short list drawn whole, without a pager.
import { $, compact, esc, iconUrl, money, retryImage, STORE_LOGO, STORE_NAME } from './ui.js';
import { t } from './i18n.js';

const view = $('#insightsView');
const linkedQuery = $('#linkedQuery');
// How many of a wave's games show before the rest are asked for, and how many of its words, the most used first, name it.
const WAVE_GAMES = 8;
const WAVE_WORDS = 5;
// How long a theme opened from a Game nổi bật or Đã lưu row stays lit.
const FLASH_MS = 3000;
// How many games of a linked store show before +N, and the monthly revenue from which a game's card says it (below it the card is about downloads).
const LINKED_GAMES = 3;
const LINKED_REVENUE = 20_000;

const gameLink = (g, extra = '', attrs = '') => `<a class="insight-game"${attrs} href="#app=${g.store}:${encodeURIComponent(g.id)}" title="${esc(g.title)}${g.developer ? ` · ${esc(g.developer)}` : ''}">
    <img class="insight-icon" src="${esc(iconUrl(g.icon, 48))}" alt="" width="24" height="24" loading="lazy" decoding="async">
    <span class="insight-title">${esc(g.title)}</span>${extra}</a>`;

const table = (head, rows, empty) => (rows.length
  ? `<table class="data-table insight-table"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`
  : `<p class="signal-empty">${empty}</p>`);
const th = (label, cls = '') => `<th scope="col"${cls && ` class="${cls}"`}><span>${esc(label)}</span></th>`;
// The day of the data is in the header; what another tab wrote under the title goes.
const clearSub = () => { $('#resultsSub').textContent = ''; };

/**
 * @param {{ day: string|null, waves: { words: string[], developers: number, downloads_month: number, revenue_month: number, games: object[] }[] }} data
 * @param {string[]} [opened]  the themes to draw with all their games shown, by their place in the list (openedWaves)
 * @param {string} [noun]  'game' or 'app', what the list is of
 */
export function renderWaves({ waves }, opened = [], noun = 'game') {
  clearSub();
  view.innerHTML = table(
    th(`Từ chung trong mô tả ${noun}`) + th(`Số ${noun}`, 'num') + th(t('downloadsMonth'), 'num') + th(t('revenueMonth'), 'num') + th(`${noun === 'app' ? 'App' : 'Game'} ra trong 12 tháng`),
    waves.map((w, i) => `<tr data-wave="${i}">
      <td class="insight-words">${esc(w.words.slice(0, WAVE_WORDS).join(' · '))}</td>
      <td class="num">${w.games.length}</td>
      <td class="num" data-field="downloads">${compact(w.downloads_month || null)}</td>
      <td class="num" data-field="revenue">${w.revenue_month ? money(w.revenue_month) : compact(null)}</td>
      <td><div class="insight-games">${w.games.map((g, i) => gameLink(g, `<span class="insight-figure" data-field="downloads">${compact(g.downloads_month || null)}</span>`, i >= WAVE_GAMES ? ' data-more hidden' : '')).join('')}
        ${w.games.length > WAVE_GAMES ? `<button type="button" class="chip insight-more" aria-expanded="false" data-more-count="${w.games.length - WAVE_GAMES}">+${w.games.length - WAVE_GAMES}</button>` : ''}</div></td>
    </tr>`), 'Chưa có làn sóng nào');
  for (const i of opened) {
    const more = view.querySelector(`tr[data-wave="${i}"] .insight-more`);
    if (more) fold(more, true);
  }
  view.scrollTop = 0;
}

/** The themes whose games are all shown, so that the tab drawn again shows them the same. */
export const openedWaves = () => [...view.querySelectorAll('.insight-more[aria-expanded="true"]')].map(more => more.closest('tr').dataset.wave);

/** Brings the theme at `index` into view and lights its row up for a few seconds. */
export function flashWave(index) {
  const row = view.querySelector(`tr[data-wave="${index}"]`);
  if (!row) return;
  row.scrollIntoView({ block: 'center' });
  row.classList.add('is-flash');
  setTimeout(() => row.classList.remove('is-flash'), FLASH_MS);
}

const devLink = (d, title = 'Xem các game của nhà phát hành') => `<a class="dev" href="#dev=${d.store}:${encodeURIComponent(d.id)}" title="${esc(title)}">${esc(d.developer)}</a>`;

/** @param {{ day: string|null, groups: { members: object[], revenue_month: number, downloads_month: number, accounts: object[], games: object[] }[] }} data */
export function renderLinked({ groups }) {
  linkedGroups = groups;
  drawLinked();
}

// The list the tab last got, so that the search draws it again without asking the server.
let linkedGroups = [];

function drawLinked() {
  clearSub();
  // A publisher stays when the text is in the name of one of its names or of one of its linked stores.
  const q = linkedQuery.value.trim().toLowerCase();
  const groups = q ? linkedGroups.filter(g => [...g.members, ...g.accounts].some(d => d.developer.toLowerCase().includes(q))) : linkedGroups;
  const figures = o => `<span class="num studio-figure" data-field="revenue">${money(o.revenue_month)}</span>
    <span class="num studio-figure" data-field="downloads">${compact(o.downloads_month || null)}</span>`;
  // A card says its downloads, and its revenue only from LINKED_REVENUE: below it the game is read by its downloads.
  const card = (game, i) => gameLink(game, `<span class="insight-figure" data-field="downloads">${compact(game.downloads_month || null)}</span>${game.revenue_month >= LINKED_REVENUE
    ? `<span class="insight-figure" data-field="revenue">${money(game.revenue_month)}</span>` : ''}`, i >= LINKED_GAMES ? ' data-more hidden' : '');
  view.innerHTML = table(
    th('Nhà phát hành') + th(t('revenueMonth'), 'num') + th(t('downloadsMonth'), 'num')
      + `<th scope="col"><div class="studio-games linked-games studio-games-head"><span>Store liên kết</span><span class="num">${esc(t('revenueMonth'))}</span><span class="num">${esc(t('downloadsMonth'))}</span><span>Game nhiều lượt tải</span></div></th>`,
    groups.map(g => `<tr>
      <td class="insight-words studio-name"><div class="linked-members">${g.members.slice(0, 3).map(m => devLink(m)).join('')}</div></td>
      <td class="num" data-field="revenue">${money(g.revenue_month)}</td>
      <td class="num" data-field="downloads">${compact(g.downloads_month || null)}</td>
      <td>${g.accounts.map((account, n) => ({ account, games: g.games.filter(game => game.account === n).sort((a, b) => b.downloads_month - a.downloads_month) }))
        .sort((a, b) => (b.account.downloads_month ?? 0) - (a.account.downloads_month ?? 0)).map(({ account, games }) => `<div class="studio-games linked-games linked-row">
        <span class="linked-account"><img class="linked-store" src="${STORE_LOGO[account.store]}" alt="${STORE_NAME[account.store]}" title="${STORE_NAME[account.store]}" width="14" height="14"><span class="linked-name">${devLink(account, account.via.length ? `AdMob: ${account.via.join(', ')}` : undefined)}${account.confirmed ? '' : '<span class="linked-unconfirmed">chưa xác nhận</span>'}</span></span>
        ${figures(account)}
        <div class="linked-cards">${games.map(card).join('')}${games.length > LINKED_GAMES ? `<button type="button" class="chip insight-more" aria-expanded="false" data-more-count="${games.length - LINKED_GAMES}">+${games.length - LINKED_GAMES}</button>` : ''}</div></div>`).join('')}</td>
    </tr>`), q ? 'Không tìm thấy' : 'Chưa có store nào');
  view.scrollTop = 0;
}

linkedQuery.addEventListener('input', drawLinked);

// Shows all of a theme's games, or its first ones only.
function fold(more, open) {
  for (const game of more.parentElement.querySelectorAll('[data-more]')) game.hidden = !open;
  more.setAttribute('aria-expanded', String(open));
  more.textContent = open ? 'Thu gọn' : `+${more.dataset.moreCount}`;
}

view.addEventListener('click', e => {
  const more = e.target.closest('.insight-more');
  // The same button folds the games back: a theme of 60 opened by mistake would otherwise fill the screen for good.
  if (more) fold(more, more.getAttribute('aria-expanded') !== 'true');
});

view.addEventListener('error', e => {
  if (e.target.tagName === 'IMG' && !retryImage(e.target)) e.target.removeAttribute('src');
}, true);
