// The WeChat | Douyin section (26/09/2026): the platforms' daily Top 100 lists as one table (the Top | New tabs went with
// Douyin's new-games list, 27/09/2026), and a game's rank history in the side panel. Mini games have no download or revenue figures anywhere, so the table's figures are those of the
// same game's iOS app (see src/minigame.js). WeChat's image host answers a request that names another site with a placeholder, so
// the icons are asked for without a referrer.
import { accountsReady, favoriteButton, onAccountChange, signedIn } from './account.js';
import { mediaSection, openMedia } from './drawer.js';
import { ageCell, perStore, sortHead, storeLogo } from './signals-ui.js';
import { $, api, compact, copyName, esc, icon, iconUrl, isAdmin, isOwner, money, NIL, positionMenu, retryImage, safeUrl, STORE_LOGO, STORE_NAME, toast } from './ui.js';

const PLATFORMS = { wx: 'WeChat', dy: 'Douyin' };
const PLATFORM_LOGO = { wx: '/img/wechat.svg', dy: '/img/douyin.svg' };
const LIST_NAMES = { bestseller: 'Doanh thu', popular: 'Phổ biến', most_played: 'Chơi nhiều' };
const APK_SOURCES = { yyb: '应用宝', taptap: 'TapTap' };
// Each platform's lists, in the order of the detail panel's boxes, with the name the page shows.
const LISTS = {
  wx: { bestseller: 'Doanh thu', popular: 'Phổ biến', most_played: 'Chơi nhiều' },
  dy: { bestseller: 'Doanh thu', popular: 'Phổ biến' },
};
const TAG_LABELS = { fresh: 'Mới vào bảng', rising: 'Tăng nhanh' };
// The dot of each tag's chip, in the colours Game nổi bật gives its own.
const TAG_DOTS = { fresh: 'fresh', rising: 'growth' };
const TAG_TITLES = { fresh: 'Chưa có trong bảng ở lần lấy trước', rising: 'Lên từ 20 bậc trong 7 ngày' };
// The genres the sources give (Gravity's for WeChat, MomoRank's for Douyin), in English. One missing here shows as it
// comes.
const GENRES = {
  休闲: 'Casual', 益智: 'Puzzle', 模拟经营: 'Tycoon', 塔防: 'Tower Defense', 消除: 'Match', 角色: 'RPG', 卡牌: 'Card',
  竞技: 'Competitive', 对战: 'PvP', 枪战: 'Shooter', 棋牌: 'Board & Card', 牌类: 'Card', 动作: 'Action', 其他: 'Other',
  策略: 'Strategy', 模拟: 'Simulation', 体育: 'Sports', 音乐: 'Music', 射击: 'Shooter', 冒险: 'Adventure', 麻将: 'Mahjong',
  三消: 'Match-3', 超休闲: 'Hyper-casual', 放置挂机: 'Idle', 解谜: 'Puzzle', 合成: 'Merge', 找茬: 'Spot the Difference',
  竞速: 'Racing', 回合战斗: 'Turn-based', 大乱斗: 'Brawl', 生存: 'Survival', 换装: 'Dress-up', 割草: 'Survivor-like',
  跑酷: 'Runner', 象棋: 'Chinese Chess', 派对游戏: 'Party', 扑克牌: 'Poker', 修仙: 'Cultivation', SLG: 'SLG',
  模拟器: 'Simulator', 模拟养成: 'Raising Sim', 寻物: 'Hidden Object', 即时战斗: 'Real-time Combat', 体育竞技: 'Sports',
  飞行射击: "Shoot 'em up", 节奏: 'Rhythm', 自走棋: 'Auto Chess', 经典桌游: 'Board Game', 沙盒建造: 'Sandbox',
  收纳整理: 'Sorting', 五子棋: 'Gomoku',
};
// "其他 · 其他" says Other once.
const genreText = genre => [...new Set(genre.split(' · ').map(g => GENRES[g] ?? g))].join(' · ');
// The iOS figures the table sorts by; none is the list's own rank order.
const SORTS = ['released', 'revenue_month', 'downloads_month'];
const view = $('#miniView');
const tabs = $('#miniTabs');
const bar = $('#miniBar');
const body = $('#miniBody');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

// The lists the Hạng header sorts by (27/09/2026), Doanh thu when the page opens.
const RANKS = LISTS.wx;
// `tab`: the list (top) or Đã lưu (saved, 27/09/2026).
const state = { tab: 'top', rank: 'bestseller', tags: new Set(), q: '', sort: null, dir: 'desc', reqId: 0, current: null, ios: null };

/** Takes the section's choices out of the page's URL (`kind=mini&rank=popular…`). */
export function readMiniParams(params) {
  state.tab = params.get('tab') === 'saved' ? 'saved' : 'top';
  state.rank = Object.hasOwn(RANKS, params.get('rank')) ? params.get('rank') : 'bestseller';
  state.tags = new Set((params.get('tags') ?? '').split(',').filter(t => t in TAG_LABELS));
  state.q = params.get('q') ?? '';
  state.sort = SORTS.includes(params.get('sort')) ? params.get('sort') : null;
  state.dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
}

/** The section's choices as URL parameters; the defaults stay out, so the plain link is the table by Doanh thu. */
export function miniParams() {
  const params = new URLSearchParams({ kind: 'mini' });
  if (state.tab === 'saved') params.set('tab', 'saved');
  if (state.rank !== 'bestseller') params.set('rank', state.rank);
  const tags = Object.keys(TAG_LABELS).filter(t => state.tags.has(t)).join(',');
  if (tags) params.set('tags', tags);
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.sort) {
    params.set('sort', state.sort);
    params.set('dir', state.dir);
  }
  return params;
}

let reload = () => {};

/** @param {() => void} load  draws the section again after a choice changes (app.js's scheduleLoad) */
export function initMinigames(load) {
  reload = load;
  // Đã lưu signed out answers with a toast, as the store tabs' does.
  tabs.addEventListener('click', e => {
    const tab = e.target.closest('[data-mini-tab]');
    if (!tab || tab.dataset.miniTab === state.tab) return;
    if (tab.dataset.miniTab === 'saved' && !signedIn()) {
      toast('Tính năng cần đăng nhập');
      return;
    }
    state.tab = tab.dataset.miniTab;
    reload();
  });
  // Stars need the account; Đã lưu drops a game unsaved, and goes back to the list on signing out.
  onAccountChange(what => {
    if (view.hidden) return;
    if (what === 'user') {
      if (state.tab === 'saved' && !signedIn()) state.tab = 'top';
      reload();
    } else if (what === 'favorites' && state.tab === 'saved') reload();
  });
  bar.addEventListener('click', async e => {
    const refresh = e.target.closest('#miniRefresh');
    if (refresh) {
      refresh.disabled = true;
      refresh.textContent = 'Đang đồng bộ…';
      try {
        await api('/api/sync/free', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sources: ['mini'] }),
        });
        toast('Đã cập nhật bảng WeChat · Douyin Mini-games');
        reload();
      } catch (err) {
        toast(`Lỗi đồng bộ WeChat · Douyin: ${err.message}`);
        refresh.disabled = false;
        refresh.textContent = 'Làm mới';
      }
      return;
    }
    const chip = e.target.closest('[data-tag]');
    if (!chip || chip.disabled) return;
    if (!state.tags.delete(chip.dataset.tag)) state.tags.add(chip.dataset.tag);
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'miniQuery') return;
    state.q = e.target.value;
    reload();
  });
  body.addEventListener('click', e => {
    // A header sorts high to low, then low to high, then back to rank order, as on Game nổi bật.
    const btn = e.target.closest('[data-sort]');
    if (btn) {
      const key = btn.dataset.sort;
      if (key !== state.sort) [state.sort, state.dir] = [key, 'desc'];
      else if (state.dir === 'desc') state.dir = 'asc';
      else state.sort = null;
      reload();
      return;
    }
    // Picking a list from the Hạng header goes back to rank order.
    const pick = e.target.closest('[data-rank]');
    if (pick) {
      state.rank = pick.dataset.rank;
      state.sort = null;
      reload();
      return;
    }
    const unmatch = e.target.closest('[data-unmatch]');
    if (unmatch) {
      dropMatch(unmatch);
      return;
    }
    if (e.target.closest('a, button')) return;
    const row = e.target.closest('tr[data-href]');
    if (row) location.hash = row.dataset.href;
  });
  body.addEventListener('error', e => {
    if (e.target.tagName === 'IMG' && !retryImage(e.target)) e.target.removeAttribute('src');
  }, true);
  // toggle does not bubble, so it is caught on the way down.
  body.addEventListener('toggle', e => {
    if (e.target.id === 'miniRankMenu' && e.newState === 'open') positionMenu(e.target, $('#miniRankOpen'));
  }, true);
  drawerBody.addEventListener('error', e => {
    if (e.target.tagName === 'IMG') retryImage(e.target);
  }, true);
  drawerBody.addEventListener('click', e => {
    const media = e.target.closest('#miniIos [data-media]');
    if (media && state.ios) openMedia({ app: state.ios }, Number(media.dataset.media));
  });
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#mini=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

// ---------- the table ----------

// The admin's remove button on a line the icon matched wrong: gone for good, the icon not asked again (27/09/2026).
async function dropMatch(btn) {
  const { game, store, id, title } = btn.dataset;
  if (!confirm(`Bỏ ${title} (${STORE_NAME[store]}) khỏi game này?`)) return;
  const [platform, gameId] = game.split(/:(.*)/);
  try {
    await api(`/api/minigames/${platform}/${encodeURIComponent(gameId)}/unmatch`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ store, id }),
    });
    reload();
  } catch (err) {
    toast(`Không bỏ được: ${err.message}`);
  }
}

/** Fetches the chosen list and draws the bar and the table. Answers out of order are dropped. */
export async function loadMinigames() {
  const reqId = ++state.reqId;
  const params = miniParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  renderTabs();
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    params.delete('kind');
    // Đã lưu is every saved game, whatever the tag chips say.
    if (params.get('tab') === 'saved') {
      params.delete('tab');
      params.delete('tags');
      params.set('view', 'saved');
    }
    const data = await api(`/api/minigames?${params}`);
    if (reqId !== state.reqId) return;
    renderBar(data);
    const empty = state.tab === 'saved' ? (state.q.trim() ? 'Không có game nào khớp.' : 'Chưa lưu game nào.') : 'Không có game nào khớp.';
    body.innerHTML = data.day ? data.rows.length ? tableHtml(data) : `<p class="signal-empty">${empty}</p>`
      : '<p class="signal-empty">Chưa có dữ liệu WeChat · Douyin. Bật ô WeChat · Douyin trong Đồng bộ dữ liệu rồi chạy đồng bộ.</p>';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được dữ liệu: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderTabs() {
  for (const tab of tabs.querySelectorAll('[data-mini-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.miniTab === state.tab));
  tabs.querySelector('[data-mini-tab="saved"]').hidden = !accountsReady();
}

function renderBar({ total, counts }) {
  const hadFocus = bar.contains(document.activeElement);
  // Drawn like Game nổi bật's filters: a dot in the tag's colour and the count in brackets.
  const chips = Object.entries(TAG_LABELS).map(([tag, label]) => {
    const n = counts?.[tag] ?? 0;
    const on = state.tags.has(tag);
    return `<button type="button" class="chip" data-tag="${tag}" aria-pressed="${on}" title="${esc(TAG_TITLES[tag])}"${n || on ? '' : ' disabled'}>
      <span class="signal-dot" data-kind="${TAG_DOTS[tag]}"></span>${esc(label)}<span class="view-count">(${n})</span></button>`;
  }).join('');
  // The count before the chips, as on Game nổi bật.
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="miniRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game</h2>
    ${state.tab === 'saved' ? '' : `<div class="chip-list signal-filters" role="group" aria-label="Lọc theo nhãn">${chips}</div>`}
    ${refreshBtn}
    <input class="table-search" id="miniQuery" type="search" placeholder="Tìm game hoặc nhà phát hành" aria-label="Tìm trong bảng" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#miniQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

// Up is a smaller rank: green with an up arrow; the day a game enters has no move to show.
const changeCell = (change, fresh) => (fresh ? '<span class="badge badge-new">Mới</span>' : change == null ? NIL
  : change === 0 ? '<span class="muted">0</span>'
    : `<span class="mini-change ${change > 0 ? 'delta-up' : 'delta-down'}">${icon(change > 0 ? 'up' : 'down')}${Math.abs(change)}</span>`);

// The mini game's Chinese name with a copy button, and its English name below (27/09/2026, in the publisher's place).
// Its star stands for the mini game and every app version (27/09/2026): lit when any is saved; a save takes the first
// tracked app version, so the game is in the store tabs' Đã lưu too, else the mini game itself.
function gameCell(a) {
  const lead = a.listings.find(l => l.tracked) ?? { store: a.platform, id: a.id };
  const also = [{ store: a.platform, id: a.id }, ...a.listings.filter(l => l.tracked)];
  return `<div class="game">
    ${favoriteButton(lead.store, lead.id, '', also)}
    <img class="game-icon" src="${esc(iconUrl(a.icon, 72))}" alt="" width="36" height="36" loading="lazy" decoding="async" referrerpolicy="no-referrer">
    <div class="game-text">
      <div class="game-head"><a class="game-title" href="#mini=${a.platform}:${encodeURIComponent(a.id)}" title="${esc(a.name)}">${esc(a.name)}</a>${copyName(a.name)}</div>
      ${a.nameEn ? `<div class="game-sub"><span class="dev" title="${esc(a.nameEn)}">${esc(a.nameEn)}</span></div>` : ''}
    </div>
  </div>`;
}

// A store's logo, and for the admin a remove button when the icon found the line.
const logoCell = a => l => storeLogo(l) + (isOwner && l.byIcon
  ? `<button type="button" class="icon-btn mini-unmatch" data-unmatch data-game="${a.platform}:${esc(a.id)}" data-store="${l.store}" data-id="${esc(l.id)}" data-title="${esc(l.title)}" title="Ghép theo icon sai? Bỏ dòng này" aria-label="Bỏ dòng này">${icon('x')}</button>`
  : '');
const platformCell = p => `<img class="mini-platform" src="${PLATFORM_LOGO[p]}" alt="${PLATFORMS[p]}" title="${PLATFORMS[p]}" width="18" height="18">`;
// Best rank first, a line each; a saved game out of today's lists has none.
const ranksCell = ranks => (ranks.length ? ranks.map(r => `<div class="mini-rank"><b>#${r.rank}</b> ${esc(LIST_NAMES[r.list] ?? r.list)}</div>`).join('') : NIL);
const apkCell = apk => {
  const url = apk && safeUrl(apk.url);
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(apk.pkg)}">${esc(APK_SOURCES[apk.source] ?? apk.source)}${icon('external')}</a>` : NIL;
};

// The game's app versions, drawn like the Game column of the store tabs: the first one's name with a logo per store. A
// tracked one opens its own panel, else its store page.
function appCell(listings) {
  const [main] = listings;
  const url = safeUrl(main.url);
  const title = esc(main.title);
  const link = main.tracked ? `<a class="game-title" href="#app=${main.store}:${encodeURIComponent(main.id)}" title="${title}">${title}</a>`
    : url ? `<a class="game-title" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${title}">${title}</a>`
      : `<span class="game-title" title="${title}">${title}</span>`;
  const dev = main.tracked ? `<a class="dev" href="#dev=${main.store}:${encodeURIComponent(main.id)}" title="Xem các game của nhà phát hành">${esc(main.developer)}</a>`
    : `<span class="dev" title="${esc(main.developer)}">${esc(main.developer)}</span>`;
  const logos = listings.map(l => `<img class="game-store" src="${STORE_LOGO[l.store]}" alt="${STORE_NAME[l.store]}" title="${STORE_NAME[l.store]}" width="14" height="14">`).join('');
  return `<div class="game">
    <img class="game-icon" src="${esc(iconUrl(main.icon, 72))}" alt="" width="36" height="36" loading="lazy" decoding="async">
    <div class="game-text">
      <div class="game-head">${logos}${link}${copyName(main.title)}</div>
      <div class="game-sub">${dev}</div>
    </div>
  </div>`;
}

// The Hạng header opens the lists to sort by; the picked one is ticked.
function rankHead() {
  const items = Object.entries(RANKS).map(([list, label]) =>
    `<button type="button" class="menu-item" data-rank="${list}" aria-current="${list === state.rank}">${esc(label)}${list === state.rank ? icon('check') : ''}</button>`).join('');
  return `<th scope="col" class="mini-ranks mini-2line"${state.sort ? '' : ' aria-sort="ascending"'}>
    <button type="button" class="sort-btn" id="miniRankOpen" popovertarget="miniRankMenu">Hạng\n${esc(RANKS[state.rank])}${icon('down')}</button>
    <div class="menu mini-rank-menu" id="miniRankMenu" popover><div class="menu-items">${items}</div></div></th>`;
}

// Two halves (27/09/2026): the mini game on the left, with its platform, its ranks, its genre and its Android app; on the
// right its app versions as Game nổi bật draws a game, a line per store (Google Play, which is the international
// version, then the App Store), in rank order unless sorted by one of their figures. No app leaves the right half empty.
// No 12-month trend column (user, 27/09/2026): its room went to Bản app.
function tableHtml({ rows }) {
  const th = (label, cls = '') => `<th scope="col"${cls ? ` class="${cls}"` : ''}><span>${label}</span></th>`;
  const sorted = sortHead({ sort: state.sort, dir: state.dir });
  const lines = (listings, cell) => (listings.length ? perStore(listings, cell) : NIL);
  return `<table class="data-table signal-table minigame-table">
    <thead><tr>
      ${th('Web', 'mini-web')}${rankHead()}${th('Game', 'col-game')}${th('Thể loại', 'mini-genre')}${th('APK')}
      ${th('Bản app', 'mini-ios')}<th scope="col" class="signal-stores" aria-label="Cửa hàng"><span></span></th>
      ${sorted('released', 'Ngày phát hành')}${sorted('revenue_month', 'Doanh thu\ntháng', 'num mini-2line')}${sorted('downloads_month', 'Lượt tải\ntháng', 'num mini-2line')}
    </tr></thead>
    <tbody>${rows.map(a => `<tr data-href="#mini=${a.platform}:${encodeURIComponent(a.id)}"${a.fresh ? ' class="is-fresh"' : ''}>
      <td class="mini-web signal-extra">${platformCell(a.platform)}</td>
      <td class="mini-ranks signal-extra">${ranksCell(a.ranks)}</td>
      <td class="col-game">${gameCell(a)}</td>
      <td class="mini-genre signal-extra">${a.genre ? esc(genreText(a.genre)) : NIL}</td>
      <td class="signal-extra">${apkCell(a.apk)}</td>
      <td class="mini-ios signal-extra">${a.listings.length ? appCell(a.listings) : NIL}</td>
      <td class="signal-stores signal-extra">${lines(a.listings, logoCell(a))}</td>
      <td class="signal-extra">${lines(a.listings, ageCell)}</td>
      <td class="num signal-extra" data-field="revenue">${lines(a.listings, l => money(l.revenue_month))}</td>
      <td class="num signal-extra" data-field="downloads">${lines(a.listings, l => compact(l.downloads_month || null))}</td>
    </tr>`).join('')}</tbody>
  </table>`;
}

// ---------- the detail panel ----------

function route() {
  const match = location.hash.match(/^#mini=(wx|dy):(.+)$/);
  let id = null;
  try {
    id = match ? decodeURIComponent(match[2]) : null;
  } catch {
    // a malformed hash opens nothing
  }
  if (id) open(match[1], id);
}

async function open(platform, id) {
  const key = `${platform}:${id}`;
  state.current = key;
  state.ios = null;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = `Chi tiết game ${PLATFORMS[platform]}`;
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton" aria-hidden="true"><span class="skeleton" style="width:40%"></span><span class="skeleton" style="width:25%"></span><span class="skeleton" style="width:90%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    const data = await api(`/api/minigames/${platform}/${encodeURIComponent(id)}`);
    if (state.current !== key) return;
    drawerBody.innerHTML = detailHtml(platform, data);
    $('#drawerTitle')?.focus();
    loadIos(platform, id, key);
  } catch (err) {
    if (state.current !== key) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được chi tiết game</h2><p>${esc(err.message)}</p></div>`;
  }
}

const kpi = (label, value, note = '') => `<div class="kpi"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${value}</div>${note ? `<div class="kpi-note">${note}</div>` : ''}</div>`;

function detailHtml(platform, { app, lists }) {
  const names = LISTS[platform];
  const boxes = Object.entries(names).map(([list, label]) => {
    const l = lists[list];
    if (l.rank == null) return kpi(label, NIL, 'Ngoài Top 100');
    return kpi(label, `#${l.rank}`, `${changeCell(l.change, l.fresh)} · ${l.streak} ngày · cao nhất #${l.best}`);
  }).join('');
  return `
    <div class="detail-head">
      <img class="detail-icon" src="${esc(iconUrl(app.icon, 160))}" alt="" width="80" height="80" referrerpolicy="no-referrer">
      <div class="detail-main">
        <div class="detail-title-row"><h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(app.name)}</h2></div>
        <p class="detail-dev">${esc(app.publisher ?? 'Nhà phát hành chưa công bố')}${app.genre ? ` · ${esc(genreText(app.genre))}` : ''}</p>
        ${app.desc ? `<p class="hint">${esc(app.desc)}</p>` : ''}
      </div>
    </div>
    <div class="kpis">${boxes}</div>
    <section class="section"><h3>Hạng theo ngày</h3><div class="panel mini-chart-panel">${chartHtml(names, lists)}</div></section>
    <div id="miniIos"></div>
    <section class="section"><h3>Thông tin</h3><div class="panel"><table class="kv-table"><tbody>
      <tr><th>Nền tảng</th><td>${esc(PLATFORMS[platform])}</td></tr>
      <tr><th>AppID</th><td>${esc(app.id)}</td></tr>
      <tr><th>Trong dữ liệu từ</th><td>${esc(app.first_seen)}</td></tr>
      <tr><th>Video</th><td>${videoLinks(app.name)}</td></tr>
    </tbody></table></div></section>`;
}

// Gameplay videos, searched by name: the only look at a game that has no app (27/09/2026).
function videoLinks(name) {
  const q = encodeURIComponent(`${name} 小游戏`);
  const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}${icon('external')}</a>`;
  return `${link(`https://www.douyin.com/search/${q}?type=video`, 'Douyin')} · ${link(`https://search.bilibili.com/all?keyword=${q}`, 'Bilibili')}`;
}

// The same game's iOS app in China, found by name on the server (src/minigame.js): its screenshots and description,
// and its own panel when it is tracked. Left out when there is none or the store does not answer.
async function loadIos(platform, id, key) {
  let ios = null;
  try {
    ({ ios } = await api(`/api/minigames/${platform}/${encodeURIComponent(id)}/ios`));
  } catch {
    // no app section
  }
  const holder = $('#miniIos');
  if (!ios || state.current !== key || !holder) return;
  state.ios = { title: ios.title, detail: { screenshots: ios.screenshots } };
  const url = safeUrl(ios.url);
  let title = esc(ios.title);
  if (ios.tracked) title = `<a href="#app=ios:${encodeURIComponent(ios.id)}">${title}</a>`;
  else if (url) title = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}${icon('external')}</a>`;
  holder.innerHTML = `<section class="section"><h3>Bản app iOS</h3><p class="detail-dev">${title} · ${esc(ios.developer)}</p></section>
    ${mediaSection(state.ios)}
    ${ios.description ? `<details class="panel section"><summary>Mô tả</summary><p class="desc">${esc(ios.description)}</p></details>` : ''}`;
}

const SERIES_COLORS = ['var(--color-primary)', 'var(--color-accent)', 'var(--color-growth)'];

// One line per list, rank 1 at the top, over every day any list held the game.
function chartHtml(names, lists) {
  const days = [...new Set(Object.values(lists).flatMap(l => l.points.map(p => p.day)))].sort();
  if (days.length < 2) return '<p class="hint">Biểu đồ hiện khi có từ 2 ngày dữ liệu.</p>';
  const W = 640;
  const H = 220;
  const pad = { l: 34, r: 12, t: 10, b: 24 };
  const x = i => pad.l + (i / (days.length - 1)) * (W - pad.l - pad.r);
  const y = rank => pad.t + ((rank - 1) / 99) * (H - pad.t - pad.b);
  const ticks = [1, 25, 50, 75, 100].map(r => `<line class="axis" x1="${pad.l}" x2="${W - pad.r}" y1="${y(r)}" y2="${y(r)}"/><text x="${pad.l - 6}" y="${y(r) + 4}" text-anchor="end">${r}</text>`).join('');
  const lines = Object.keys(names).map((list, i) => {
    const byDay = new Map(lists[list].points.map(p => [p.day, p.rank]));
    // A day out of the list breaks the line.
    let d = '';
    let pen = false;
    days.forEach((day, j) => {
      const rank = byDay.get(day);
      if (rank == null) pen = false;
      else {
        d += `${pen ? 'L' : 'M'}${x(j).toFixed(1)},${y(rank).toFixed(1)}`;
        pen = true;
      }
    });
    const dots = days.map((day, j) => (byDay.has(day) ? `<circle cx="${x(j).toFixed(1)}" cy="${y(byDay.get(day)).toFixed(1)}" r="2.5" fill="${SERIES_COLORS[i]}"><title>${esc(day)} · ${esc(names[list])} #${byDay.get(day)}</title></circle>` : '')).join('');
    return `<path d="${d}" fill="none" stroke="${SERIES_COLORS[i]}" stroke-width="2"/>${dots}`;
  }).join('');
  const labels = `<text x="${pad.l}" y="${H - 6}">${esc(days[0])}</text><text x="${W - pad.r}" y="${H - 6}" text-anchor="end">${esc(days.at(-1))}</text>`;
  const legend = Object.keys(names).map((list, i) => `<span><span class="signal-dot" style="background:${SERIES_COLORS[i]}"></span>${esc(names[list])}</span>`).join('');
  return `<svg class="mini-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Hạng theo ngày">${ticks}${lines}${labels}</svg><div class="mini-legend">${legend}</div>`;
}

/** Clears the table when the section is left, so the other kind's rows never show under it. */
export function resetMini() {
  state.reqId++;
  body.innerHTML = '';
  bar.innerHTML = '';
  state.tab = 'top';
}
