// Web Game section (GameDistribution HTML5 · FreeToGame Browser · itch.io WebGL/HTML5).
import { $, api, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, safeUrl, STORE_LOGO, STORE_NAME, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';

const view = $('#webView');
const bar = $('#webBar');
const body = $('#webBody');
const pager = $('#webPager');
const sidebarFilters = $('#webFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const SOURCE_LABEL = {
  gamedistribution: 'GameDistribution',
  freetogame: 'FreeToGame',
  itch: 'itch.io',
};

const state = {
  q: '',
  source: '',
  genre: '',
  sort: 'rank',
  dir: 'asc',
  page: 1,
  reqId: 0,
  current: null,
  currentApp: null,
  genres: [],
  sources: {},
};

let reload = () => {};

export function readWebParams(params) {
  state.q = params.get('q') ?? '';
  state.source = params.get('source') ?? '';
  state.genre = params.get('genre') ?? '';
  state.sort = params.get('sort') ?? 'rank';
  state.dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function webParams() {
  const params = new URLSearchParams({ kind: 'web' });
  if (state.source) params.set('source', state.source);
  if (state.genre) params.set('genre', state.genre);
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
        <label for="webSource">Nguồn Web Game</label>
        <select id="webSource">
          <option value="">Tất cả nguồn</option>
          <option value="gamedistribution"${state.source === 'gamedistribution' ? ' selected' : ''}>GameDistribution (${state.sources.gamedistribution ?? 0})</option>
          <option value="freetogame"${state.source === 'freetogame' ? ' selected' : ''}>FreeToGame Browser (${state.sources.freetogame ?? 0})</option>
          <option value="itch"${state.source === 'itch' ? ' selected' : ''}>itch.io HTML5/WebGL (${state.sources.itch ?? 0})</option>
        </select>
      </div>
      <div class="field">
        <label for="webGenre">Thể loại</label>
        <select id="webGenre">
          <option value="">Tất cả thể loại</option>
          ${state.genres.map(g => `<option value="${esc(g)}"${state.genre === g ? ' selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="webReset">Xóa bộ lọc Web Game</button>
    </div>`;
}

export function initWebGames(load) {
  reload = load;
  sidebarFilters.addEventListener('change', e => {
    if (e.target.id === 'webSource') state.source = e.target.value;
    else if (e.target.id === 'webGenre') state.genre = e.target.value;
    else return;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#webReset')) return;
    state.source = '';
    state.genre = '';
    state.q = '';
    state.page = 1;
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'webQuery') return;
    state.q = e.target.value;
    state.page = 1;
    reload();
  });
  bar.addEventListener('click', async e => {
    const chip = e.target.closest('[data-web-src]');
    if (chip) {
      state.source = state.source === chip.dataset.webSrc ? '' : chip.dataset.webSrc;
      state.page = 1;
      reload();
      return;
    }
    const btn = e.target.closest('#webRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sources: ['web'] }),
      });
      toast('Đã cập nhật dữ liệu Web Game');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Web Game: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const sortBtn = e.target.closest('[data-web-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.webSort;
      if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else [state.sort, state.dir] = [k, k === 'released' ? 'desc' : 'asc'];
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
    const media = e.target.closest('#webMedia [data-media]');
    if (media && state.currentApp) openMedia({ app: state.currentApp }, Number(media.dataset.media));
  });
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#web=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

export function resetWebGames() {
  state.reqId++;
  sidebarFilters.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
  pager.innerHTML = '';
}

export async function loadWebGames() {
  const reqId = ++state.reqId;
  const params = webParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const query = new URLSearchParams(params);
    query.delete('kind');
    const data = await api(`/api/webgames?${query}`);
    if (reqId !== state.reqId) return;
    state.genres = data.genres ?? [];
    state.sources = data.sources ?? {};
    renderSidebar();
    renderBar(data);
    body.innerHTML = data.rows.length
      ? tableHtml(data.rows)
      : '<p class="signal-empty">Chưa có Web Game nào khớp bộ lọc. Bấm Làm mới để tải từ GameDistribution, FreeToGame và itch.io.</p>';
    pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được Web Game: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderBar({ total, sources }) {
  const hadFocus = bar.contains(document.activeElement);
  const chips = Object.entries(SOURCE_LABEL).map(([k, label]) => {
    const n = sources?.[k] ?? 0;
    const on = state.source === k;
    return `<button type="button" class="chip" data-web-src="${k}" aria-pressed="${on}">${esc(label)}<span class="view-count">(${n})</span></button>`;
  }).join('');
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="webRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} Web Game</h2>
    <div class="chip-list signal-filters">${chips}</div>
    ${refreshBtn}
    <input class="table-search" id="webQuery" type="search" placeholder="Tìm Web Game, studio, tag..." aria-label="Tìm Web Game" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#webQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

function sortTh(key, label, cls = '') {
  const active = state.sort === key;
  const ariaSort = active ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls ? ` class="${cls}"` : ''}${ariaSort}><button type="button" class="sort-btn" data-web-sort="${key}">${esc(label)}${icon(active ? (state.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
}

function tableHtml(rows) {
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      ${sortTh('rank', 'Hạng', 'num')}
      ${sortTh('title', 'Web Game', 'col-game')}
      <th scope="col"><span>Nguồn</span></th>
      <th scope="col"><span>Thể loại</span></th>
      <th scope="col"><span>Nền tảng</span></th>
      ${sortTh('released', 'Phát hành')}
      <th scope="col"><span>Tags</span></th>
      <th scope="col"><span>Bản Mobile</span></th>
      <th scope="col"><span>Chơi</span></th>
    </tr></thead>
    <tbody>${rows.map(g => `<tr data-href="#web=${encodeURIComponent(g.id)}">
      <td class="num">#${g.rank}</td>
      <td class="col-game"><div class="game">
        <img class="steam-capsule" src="${esc(safeUrl(g.thumbnail))}" alt="" width="80" height="45" loading="lazy">
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#web=${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
          <div class="game-sub"><span class="dev">${esc(g.developer)}</span></div>
        </div>
      </div></td>
      <td><span class="badge source-badge" data-source="${esc(g.source)}">${esc(SOURCE_LABEL[g.source] ?? g.source)}</span></td>
      <td>${esc(g.genre)}</td>
      <td class="muted">${esc(g.platform)}</td>
      <td>${dateCell(g.released)}</td>
      <td class="steam-tags">${esc((g.tags ?? []).slice(0, 3).join(' · ')) || NIL}</td>
      <td class="steam-mobiles">${(g.mobiles ?? []).length ? g.mobiles.map(m => `<a class="steam-mobile" href="#app=${m.store}:${encodeURIComponent(m.id)}" title="${esc(m.title)} (${STORE_NAME[m.store]})"><img src="${STORE_LOGO[m.store]}" alt="${STORE_NAME[m.store]}" width="16" height="16"></a>`).join('') : NIL}</td>
      <td>${safeUrl(g.play_url) ? `<a class="ext-pill" href="${esc(safeUrl(g.play_url))}" target="_blank" rel="noopener noreferrer">Mở${icon('external')}</a>` : NIL}</td>
    </tr>`).join('')}</tbody>
  </table>`;
}

function route() {
  const m = location.hash.match(/^#web=(.+)$/);
  if (!m) return;
  open(decodeURIComponent(m[1]));
}

async function open(id) {
  state.current = id;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = 'Chi tiết Web Game';
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    const g = await api(`/api/webgames/${encodeURIComponent(id)}`);
    if (state.current !== id) return;
    state.currentApp = { title: g.title, detail: { screenshots: g.screenshots ?? [] } };
    drawerBody.innerHTML = `
      ${g.thumbnail ? `<img class="steam-hero" src="${esc(safeUrl(g.thumbnail))}" alt="${esc(g.title)}">` : ''}
      <div class="detail-head">
        <div class="detail-main">
          <div class="detail-title-row">
            <img class="detail-store" src="/img/webgame.svg" alt="Web Game" width="20" height="20">
            <h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(g.title)}</h2>
            ${copyName(g.title)}
          </div>
          <p class="detail-dev">${esc(g.developer)} · ${esc(g.genre)} · ${esc(g.platform)}</p>
          <div class="detail-badges">
            <span class="badge source-badge" data-source="${esc(g.source)}">${esc(SOURCE_LABEL[g.source] ?? g.source)}</span>
            ${(g.tags ?? []).map(tg => `<span class="badge badge-neutral">${esc(tg)}</span>`).join('')}
          </div>
          <div class="detail-links">
            ${safeUrl(g.play_url) ? `<a href="${esc(safeUrl(g.play_url))}" target="_blank" rel="noopener noreferrer">Chơi / Mở Web Game${icon('external')}</a>` : ''}
            ${safeUrl(g.store_url) && g.store_url !== g.play_url ? `<a href="${esc(safeUrl(g.store_url))}" target="_blank" rel="noopener noreferrer">Trang thông tin${icon('external')}</a>` : ''}
            ${(g.mobiles ?? []).map(m => `<a href="#app=${m.store}:${encodeURIComponent(m.id)}">Bản ${STORE_NAME[m.store]}: ${esc(m.title)}</a>`).join('')}
          </div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">Nguồn dữ liệu</div><div class="kpi-value">${esc(SOURCE_LABEL[g.source] ?? g.source)}</div></div>
        <div class="kpi"><div class="kpi-label">Hạng nguồn</div><div class="kpi-value">#${g.rank}</div></div>
        <div class="kpi"><div class="kpi-label">Ngày phát hành</div><div class="kpi-value">${g.released ? esc(g.released) : NIL}</div></div>
      </div>
      <div id="webMedia">${mediaSection(state.currentApp)}</div>
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== id) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được Web Game</h2><p>${esc(err.message)}</p></div>`;
  }
}

