// Steam (SteamDB · SteamSpy · Steam Charts) section.
import { $, api, compact, copyName, COUNTRY_NAMES, dateCell, esc, flagUrl, full, icon, isAdmin, money, NIL, onPageChange, pagerHtml, relativeAge, safeUrl, STORE_LOGO, STORE_NAME, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';

const view = $('#steamView');
const bar = $('#steamBar');
const body = $('#steamBody');
const pager = $('#steamPager');
const sidebarFilters = $('#steamFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const state = {
  q: '',
  list: 'top',
  tag: '',
  tone: '',
  sort: 'ccu',
  dir: 'desc',
  page: 1,
  reqId: 0,
  current: null,
  currentApp: null,
  tags: [],
};

let reload = () => {};

export function readSteamParams(params) {
  state.q = params.get('q') ?? '';
  state.list = params.get('list') ?? 'top';
  state.tag = params.get('tag') ?? '';
  state.tone = params.get('tone') ?? '';
  state.sort = params.get('sort') ?? 'ccu';
  state.dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function steamParams() {
  const params = new URLSearchParams({ kind: 'steam' });
  if (state.list !== 'top') params.set('list', state.list);
  if (state.tag) params.set('tag', state.tag);
  if (state.tone) params.set('tone', state.tone);
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.sort !== 'ccu' || state.dir !== 'desc') {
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
        <label for="steamList">Bảng Steam (SteamDB)</label>
        <select id="steamList">
          <option value="top"${state.list === 'top' ? ' selected' : ''}>Tất cả Top Steam</option>
          <option value="trending"${state.list === 'trending' ? ' selected' : ''}>Popular &amp; Trending</option>
          <option value="indie"${state.list === 'indie' ? ' selected' : ''}>Indie Nổi bật</option>
        </select>
      </div>
      <div class="field">
        <label for="steamTag">Tag</label>
        <select id="steamTag">
          <option value="">Tất cả tag</option>
          ${state.tags.map(tg => `<option value="${esc(tg)}"${state.tag === tg ? ' selected' : ''}>${esc(tg)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="steamTone">Đánh giá Steam</label>
        <select id="steamTone">
          <option value="">Tất cả</option>
          <option value="positive"${state.tone === 'positive' ? ' selected' : ''}>Positive</option>
          <option value="mixed"${state.tone === 'mixed' ? ' selected' : ''}>Mixed</option>
          <option value="negative"${state.tone === 'negative' ? ' selected' : ''}>Negative</option>
        </select>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="steamReset">Xóa bộ lọc Steam</button>
    </div>`;
}

export function initSteam(load) {
  reload = load;
  sidebarFilters.addEventListener('change', e => {
    if (e.target.id === 'steamList') state.list = e.target.value;
    else if (e.target.id === 'steamTag') state.tag = e.target.value;
    else if (e.target.id === 'steamTone') state.tone = e.target.value;
    else return;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#steamReset')) return;
    state.list = 'top';
    state.tag = '';
    state.tone = '';
    state.q = '';
    state.page = 1;
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'steamQuery') return;
    state.q = e.target.value;
    state.page = 1;
    reload();
  });
  bar.addEventListener('click', async e => {
    const btn = e.target.closest('#steamRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sources: ['steam'] }),
      });
      toast('Đã cập nhật dữ liệu Steam (SteamDB)');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Steam: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const sortBtn = e.target.closest('[data-steam-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.steamSort;
      if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else [state.sort, state.dir] = [k, 'desc'];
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
    const media = e.target.closest('#steamMedia [data-media]');
    if (media && state.currentApp) openMedia({ app: state.currentApp }, Number(media.dataset.media));
  });
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#steam=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

export function resetSteam() {
  state.reqId++;
  sidebarFilters.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
  pager.innerHTML = '';
}

export async function loadSteam() {
  const reqId = ++state.reqId;
  const params = steamParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const query = new URLSearchParams(params);
    query.delete('kind');
    const data = await api(`/api/steam?${query}`);
    if (reqId !== state.reqId) return;
    state.tags = data.tags ?? [];
    renderSidebar();
    renderBar(data);
    body.innerHTML = data.rows.length ? tableHtml(data.rows) : '<p class="signal-empty">Không có game Steam nào khớp bộ lọc.</p>';
    pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được dữ liệu Steam: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderBar({ total }) {
  const hadFocus = bar.contains(document.activeElement);
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="steamRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game Steam · SteamDB</h2>
    ${refreshBtn}
    <input class="table-search" id="steamQuery" type="search" placeholder="Tìm game Steam hoặc studio..." aria-label="Tìm game Steam" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#steamQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

function sortTh(key, label, cls = '') {
  const active = state.sort === key;
  const ariaSort = active ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls ? ` class="${cls}"` : ''}${ariaSort}><button type="button" class="sort-btn" data-steam-sort="${key}">${esc(label)}${icon(active ? (state.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
}

function tableHtml(rows) {
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      <th scope="col" class="col-game"><span>Game</span></th>
      <th scope="col"><span>Tags</span></th>
      ${sortTh('price', 'Giá', 'num')}
      <th scope="col"><span>Đánh giá</span></th>
      ${sortTh('ccu', 'CCU đỉnh', 'num')}
      ${sortTh('revenue', 'Doanh thu ước tính', 'num')}
      ${sortTh('owners', 'Lượt sở hữu', 'num')}
      <th scope="col"><span>SteamDB</span></th>
      <th scope="col"><span>Bản Mobile</span></th>
    </tr></thead>
    <tbody>${rows.map(g => `<tr data-href="#steam=${encodeURIComponent(g.id)}">
      <td class="col-game"><div class="game">
        <img class="steam-capsule" src="${esc(safeUrl(g.capsule))}" alt="" width="80" height="30" loading="lazy">
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#steam=${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
          <div class="game-sub"><span class="dev">${esc(g.developer)}</span></div>
        </div>
      </div></td>
      <td class="steam-tags">${esc((g.tags ?? []).slice(0, 4).join(' · ')) || NIL}</td>
      <td class="num">${g.price ? `$${g.price.toFixed(2)}` : 'Miễn phí'}</td>
      <td><span class="steam-review" data-tone="${esc(g.review_tone)}">${esc(g.review_summary)}</span><span class="steam-review-count">${full(g.review_count)} đánh giá</span></td>
      <td class="num">${compact(g.ccu)}</td>
      <td class="num" data-field="revenue">${money(g.revenue_est)}</td>
      <td class="num" data-field="downloads">${compact(g.owners_est)}</td>
      <td><a class="ext-pill" href="https://steamdb.info/app/${encodeURIComponent(g.id)}/charts/" target="_blank" rel="noopener noreferrer" title="Xem biểu đồ CCU & giá trên SteamDB">SteamDB${icon('external')}</a></td>
      <td class="steam-mobiles">${(g.mobiles ?? []).length ? g.mobiles.map(m => `<a class="steam-mobile" href="#app=${m.store}:${encodeURIComponent(m.id)}" title="${esc(m.title)} (${STORE_NAME[m.store]})"><img src="${STORE_LOGO[m.store]}" alt="${STORE_NAME[m.store]}" width="16" height="16"></a>`).join('') : NIL}</td>
    </tr>`).join('')}</tbody>
  </table>`;
}

function route() {
  const m = location.hash.match(/^#steam=(.+)$/);
  if (!m) return;
  open(decodeURIComponent(m[1]));
}

async function open(id) {
  state.current = id;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = 'Chi tiết game Steam · SteamDB';
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    const g = await api(`/api/steam/${encodeURIComponent(id)}`);
    if (state.current !== id) return;
    state.currentApp = { title: g.title, detail: { screenshots: g.screenshots ?? [] } };
    const deltaHtml = d => (d == null || d === 0 ? '' : ` <span class="${d > 0 ? 'delta-up' : 'delta-down'}">(${d > 0 ? '+' : ''}${d})</span>`);
    const ranks = (g.ranks ?? []).length
      ? `<section class="section"><h3>Bảng xếp hạng Steam</h3><div class="panel"><table class="mini-table steam-ranks"><thead><tr><th>Khu vực</th><th>Bảng</th><th class="num">Hạng</th></tr></thead><tbody>
          ${g.ranks.map(r => `<tr><td><span class="steam-country"><img class="steam-flag" src="${esc(flagUrl(r.country))}" alt="" width="16" height="12">${esc(COUNTRY_NAMES[r.country.toLowerCase()] ?? r.country.toUpperCase())}</span></td><td>${esc(r.chart)}</td><td class="num">#${r.rank}${deltaHtml(r.delta)}</td></tr>`).join('')}
        </tbody></table></div></section>`
      : '';
    drawerBody.innerHTML = `
      ${g.hero ? `<img class="steam-hero" src="${esc(safeUrl(g.hero))}" alt="${esc(g.title)}">` : ''}
      <div class="detail-head">
        <div class="detail-main">
          <div class="detail-title-row">
            <img class="detail-store" src="/img/steam.svg" alt="Steam" width="20" height="20">
            <h2 class="detail-title" id="drawerTitle" tabindex="-1"><a href="https://store.steampowered.com/app/${encodeURIComponent(g.id)}" target="_blank" rel="noopener noreferrer">${esc(g.title)}</a></h2>
            ${copyName(g.title)}
          </div>
          <p class="detail-dev">${esc(g.developer)} · AppID ${esc(g.id)}</p>
          <div class="detail-badges">${(g.tags ?? []).map(tg => `<span class="badge badge-neutral">${esc(tg)}</span>`).join('')}</div>
          <div class="detail-links">
            <a href="https://store.steampowered.com/app/${encodeURIComponent(g.id)}" target="_blank" rel="noopener noreferrer">Steam Store${icon('external')}</a>
            <a href="https://steamdb.info/app/${encodeURIComponent(g.id)}/charts/" target="_blank" rel="noopener noreferrer">SteamDB Charts${icon('external')}</a>
            <a href="https://steamdb.info/app/${encodeURIComponent(g.id)}/info/" target="_blank" rel="noopener noreferrer">SteamDB Info${icon('external')}</a>
            ${(g.mobiles ?? []).map(m => `<a href="#app=${m.store}:${encodeURIComponent(m.id)}">Bản ${STORE_NAME[m.store]}: ${esc(m.title)}</a>`).join('')}
          </div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">CCU đỉnh</div><div class="kpi-value">${full(g.ccu)}</div></div>
        <div class="kpi" data-field="revenue"><div class="kpi-label">Doanh thu ước tính</div><div class="kpi-value">${money(g.revenue_est)}</div></div>
        <div class="kpi" data-field="downloads"><div class="kpi-label">Lượt sở hữu</div><div class="kpi-value">${compact(g.owners_est)}</div></div>
        <div class="kpi"><div class="kpi-label">Đánh giá Steam</div><div class="kpi-value"><span class="steam-review" data-tone="${esc(g.review_tone)}">${esc(g.review_summary)}</span></div><div class="kpi-note">${full(g.review_count)} đánh giá</div></div>
        <div class="kpi"><div class="kpi-label">Giá</div><div class="kpi-value">${g.price ? `$${g.price.toFixed(2)}` : 'Miễn phí'}</div></div>
        <div class="kpi"><div class="kpi-label">Ngày phát hành</div><div class="kpi-value">${g.released ? esc(g.released) : NIL}</div><div class="kpi-note">${esc(relativeAge(g.released))}</div></div>
      </div>
      <div id="steamMedia">${mediaSection(state.currentApp)}</div>
      ${ranks}
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== id) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được game Steam</h2><p>${esc(err.message)}</p></div>`;
  }
}
