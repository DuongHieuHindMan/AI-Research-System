// Console section: PlayStation (PS5/PS4), Xbox (Series X|S / Game Pass), Nintendo Switch.
import { $, api, compact, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, relativeAge, safeUrl, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';

const view = $('#consoleView');
const bar = $('#consoleBar');
const body = $('#consoleBody');
const pager = $('#consolePager');
const sidebarFilters = $('#consoleFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const CONSOLE_META = {
  ps: { name: 'PlayStation', logo: '/img/playstation.svg' },
  xbox: { name: 'Xbox', logo: '/img/xbox.svg' },
  nintendo: { name: 'Nintendo Switch', logo: '/img/nintendo.svg' },
};

const state = {
  q: '',
  platform: '',
  genre: '',
  pricing: '',
  sort: 'rank',
  dir: 'asc',
  page: 1,
  reqId: 0,
  current: null,
  currentApp: null,
  genres: [],
  counts: {},
};

let reload = () => {};

export function readConsoleParams(params) {
  state.q = params.get('q') ?? '';
  state.platform = params.get('platform') ?? '';
  state.genre = params.get('genre') ?? '';
  state.pricing = params.get('pricing') ?? '';
  state.sort = params.get('sort') ?? 'rank';
  state.dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function consoleParams() {
  const params = new URLSearchParams({ kind: 'console' });
  if (state.platform) params.set('platform', state.platform);
  if (state.genre) params.set('genre', state.genre);
  if (state.pricing) params.set('pricing', state.pricing);
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.sort !== 'rank' || state.dir !== 'asc') {
    params.set('sort', state.sort);
    params.set('dir', state.dir);
  }
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

function renderSidebar() {
  sidebarFilters.hidden = false;
  sidebarFilters.innerHTML = `
    <div class="steam-filter-group">
      <div class="field">
        <label for="consolePlatform">Hệ máy Console</label>
        <select id="consolePlatform">
          <option value="">Tất cả hệ máy</option>
          <option value="ps"${state.platform === 'ps' ? ' selected' : ''}>PlayStation (${state.counts.ps ?? 0})</option>
          <option value="xbox"${state.platform === 'xbox' ? ' selected' : ''}>Xbox (${state.counts.xbox ?? 0})</option>
          <option value="nintendo"${state.platform === 'nintendo' ? ' selected' : ''}>Nintendo Switch (${state.counts.nintendo ?? 0})</option>
        </select>
      </div>
      <div class="field">
        <label for="consoleGenre">Thể loại</label>
        <select id="consoleGenre">
          <option value="">Tất cả thể loại</option>
          ${state.genres.map(g => `<option value="${esc(g)}"${state.genre === g ? ' selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="consolePricing">Mức giá</label>
        <select id="consolePricing">
          <option value="">Tất cả</option>
          <option value="free"${state.pricing === 'free' ? ' selected' : ''}>Miễn phí (Free-to-Play)</option>
          <option value="paid"${state.pricing === 'paid' ? ' selected' : ''}>Trả phí</option>
          <option value="discount"${state.pricing === 'discount' ? ' selected' : ''}>Đang giảm giá</option>
        </select>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="consoleReset">Xóa bộ lọc Console</button>
    </div>`;
}

export function initConsole(load) {
  reload = load;
  sidebarFilters.addEventListener('change', e => {
    if (e.target.id === 'consolePlatform') state.platform = e.target.value;
    else if (e.target.id === 'consoleGenre') state.genre = e.target.value;
    else if (e.target.id === 'consolePricing') state.pricing = e.target.value;
    else return;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#consoleReset')) return;
    state.platform = '';
    state.genre = '';
    state.pricing = '';
    state.q = '';
    state.page = 1;
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'consoleQuery') return;
    state.q = e.target.value;
    state.page = 1;
    reload();
  });
  bar.addEventListener('click', async e => {
    const chip = e.target.closest('[data-console-plat]');
    if (chip) {
      state.platform = state.platform === chip.dataset.consolePlat ? '' : chip.dataset.consolePlat;
      state.page = 1;
      reload();
      return;
    }
    const btn = e.target.closest('#consoleRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sources: ['console'] }),
      });
      toast('Đã cập nhật dữ liệu Console (PS · Xbox · Nintendo)');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Console: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const sortBtn = e.target.closest('[data-console-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.consoleSort;
      if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else [state.sort, state.dir] = [k, ['price', 'discount', 'score', 'released'].includes(k) ? 'desc' : 'asc'];
      state.page = 1;
      reload();
      return;
    }
    if (e.target.closest('a, button')) return;
    const row = e.target.closest('tr[data-href]');
    if (row) location.hash = row.dataset.href;
  });
  onPageChange(pager, page => {
    state.page = page;
    reload();
  });
  drawerBody.addEventListener('click', e => {
    const media = e.target.closest('#consoleMedia [data-media]');
    if (media && state.currentApp) openMedia({ app: state.currentApp }, Number(media.dataset.media));
  });
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#console=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

export function resetConsole() {
  state.reqId++;
  sidebarFilters.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
  pager.innerHTML = '';
}

export async function loadConsole() {
  const reqId = ++state.reqId;
  const params = consoleParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const query = new URLSearchParams(params);
    query.delete('kind');
    const data = await api(`/api/console?${query}`);
    if (reqId !== state.reqId) return;
    state.genres = data.genres ?? [];
    state.counts = data.counts ?? {};
    renderSidebar();
    renderBar(data);
    body.innerHTML = data.rows.length
      ? tableHtml(data.rows)
      : '<p class="signal-empty">Chưa có game Console nào khớp bộ lọc. Bấm Làm mới để tải từ PlayStation, Xbox và Nintendo eShop.</p>';
    pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được dữ liệu Console: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderBar({ total, counts }) {
  const hadFocus = bar.contains(document.activeElement);
  const chips = Object.entries(CONSOLE_META).map(([k, m]) => {
    const n = counts?.[k] ?? 0;
    const on = state.platform === k;
    return `<button type="button" class="chip" data-console-plat="${k}" aria-pressed="${on}"><img src="${m.logo}" alt="" width="14" height="14">${esc(m.name)}<span class="view-count">(${n})</span></button>`;
  }).join('');
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="consoleRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game Console</h2>
    <div class="chip-list signal-filters">${chips}</div>
    ${refreshBtn}
    <input class="table-search" id="consoleQuery" type="search" placeholder="Tìm game PS, Xbox, Nintendo..." aria-label="Tìm game Console" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#consoleQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

function sortTh(key, label, cls = '') {
  const active = state.sort === key;
  const ariaSort = active ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls ? ` class="${cls}"` : ''}${ariaSort}><button type="button" class="sort-btn" data-console-sort="${key}">${esc(label)}${icon(active ? (state.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
}

function fmtPrice(g) {
  const sym = g.currency === 'GBP' ? '£' : g.currency === 'EUR' ? '€' : '$';
  if (!g.price) return '<span class="badge badge-gp">Miễn phí</span>';
  const main = `${sym}${Number(g.price).toFixed(2)}`;
  if (g.discount_pct > 0 && g.base_price > g.price) {
    return `<span class="price-sale">${main}</span> <span class="badge badge-discount">-${g.discount_pct}%</span>`;
  }
  return main;
}

function tableHtml(rows) {
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      <th scope="col"><span>Hệ máy</span></th>
      ${sortTh('rank', 'Hạng', 'num')}
      ${sortTh('title', 'Game', 'col-game')}
      <th scope="col"><span>Thể loại</span></th>
      ${sortTh('released', 'Phát hành')}
      ${sortTh('price', 'Giá', 'num')}
      ${sortTh('score', 'Đánh giá', 'num')}
      <th scope="col"><span>Store</span></th>
    </tr></thead>
    <tbody>${rows.map(g => {
      const m = CONSOLE_META[g.platform] ?? { name: g.platform, logo: '/img/console.svg' };
      return `<tr data-href="#console=${g.platform}:${encodeURIComponent(g.id)}">
        <td><span class="console-plat"><img src="${m.logo}" alt="${esc(m.name)}" width="18" height="18"><span>${esc((g.sub_platforms ?? [])[0] || m.name)}</span></span></td>
        <td class="num">#${g.rank}</td>
        <td class="col-game"><div class="game">
          <img class="game-icon" src="${esc(safeUrl(g.cover))}" alt="" width="36" height="36" loading="lazy">
          <div class="game-text">
            <div class="game-head"><a class="game-title" href="#console=${g.platform}:${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
            <div class="game-sub"><span class="dev">${esc(g.publisher)}</span></div>
          </div>
        </div></td>
        <td>${esc(g.genre)}</td>
        <td>${dateCell(g.released)}</td>
        <td class="num">${fmtPrice(g)}</td>
        <td class="num">${g.score ? `<span class="score">${icon('star')}${g.score.toFixed(1)}</span>${g.ratings ? ` <span class="muted">(${compact(g.ratings)})</span>` : ''}` : NIL}</td>
        <td>${safeUrl(g.store_url) ? `<a class="ext-pill" href="${esc(safeUrl(g.store_url))}" target="_blank" rel="noopener noreferrer">Store${icon('external')}</a>` : NIL}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`;
}

function route() {
  const m = location.hash.match(/^#console=(ps|xbox|nintendo):(.+)$/);
  if (!m) return;
  open(m[1], decodeURIComponent(m[2]));
}

async function open(platform, id) {
  const key = `${platform}:${id}`;
  state.current = key;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  const m = CONSOLE_META[platform] ?? { name: platform, logo: '/img/console.svg' };
  $('#drawerLabel').textContent = `Chi tiết game ${m.name}`;
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    const g = await api(`/api/console/${platform}/${encodeURIComponent(id)}`);
    if (state.current !== key) return;
    state.currentApp = { title: g.title, detail: { screenshots: g.screenshots ?? [] } };
    const sym = g.currency === 'GBP' ? '£' : g.currency === 'EUR' ? '€' : '$';
    drawerBody.innerHTML = `
      ${g.hero ? `<img class="steam-hero" src="${esc(safeUrl(g.hero))}" alt="${esc(g.title)}">` : ''}
      <div class="detail-head">
        <div class="detail-main">
          <div class="detail-title-row">
            <img class="detail-store" src="${m.logo}" alt="${esc(m.name)}" width="20" height="20">
            <h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(g.title)}</h2>
            ${copyName(g.title)}
          </div>
          <p class="detail-dev">${esc(g.publisher)} · ${esc(g.genre)} · ${esc(g.chart)}</p>
          <div class="detail-badges">
            ${(g.sub_platforms ?? []).map(p => `<span class="badge badge-ios">${esc(p)}</span>`).join('')}
            ${(g.tags ?? []).map(tg => `<span class="badge badge-neutral">${esc(tg)}</span>`).join('')}
          </div>
          <div class="detail-links">
            ${safeUrl(g.store_url) ? `<a href="${esc(safeUrl(g.store_url))}" target="_blank" rel="noopener noreferrer">Mở trên ${esc(m.name)} Store${icon('external')}</a>` : ''}
          </div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">Giá bán</div><div class="kpi-value">${g.price ? `${sym}${Number(g.price).toFixed(2)}` : 'Miễn phí'}</div>${g.discount_pct > 0 ? `<div class="kpi-note delta-up">Giảm -${g.discount_pct}% (gốc ${sym}${Number(g.base_price).toFixed(2)})</div>` : ''}</div>
        <div class="kpi"><div class="kpi-label">Ngày phát hành</div><div class="kpi-value">${g.released ? esc(g.released) : NIL}</div><div class="kpi-note">${esc(relativeAge(g.released))}</div></div>
        <div class="kpi"><div class="kpi-label">Đánh giá Store</div><div class="kpi-value">${g.score ? `${g.score.toFixed(1)} ★` : NIL}</div>${g.ratings ? `<div class="kpi-note">${compact(g.ratings)} lượt đánh giá</div>` : ''}</div>
      </div>
      <div id="consoleMedia">${mediaSection(state.currentApp)}</div>
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== key) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được game Console</h2><p>${esc(err.message)}</p></div>`;
  }
}

