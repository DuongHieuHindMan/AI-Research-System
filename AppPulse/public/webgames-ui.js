// Web Game section: one sub-tab per game site ("Tất cả" + a tab per source), each with its own search, sort and paging
// done on the server (GET /api/webgames?site=&q=&sort=&dir=&page=). The drawer adds the same game on other sites and the
// per-source metric table (compareSection from generic-ui.js, data: GET /api/webgames/ref/:id).
import { $, api, compact, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, relativeAge, safeUrl, STORE_LOGO, STORE_NAME, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';
import { compareSection } from './generic-ui.js';

const view = $('#webView');
const bar = $('#webBar');
const body = $('#webBody');
const pager = $('#webPager');
const sidebarFilters = $('#webFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const METRIC_LABEL = {
  plays: 'Lượt chơi', votes: 'Lượt bình chọn', likes: 'Lượt thích', rating: 'Điểm đánh giá (0–100)',
  quality: 'Điểm chất lượng GamePix (0–100)', votes_30d: 'Phiếu bình chọn trong 30 ngày', plays_30d: 'Lượt chơi tăng trong 30 ngày', rank: 'Hạng trên site',
};
const METRIC_ORDER = ['plays', 'votes', 'likes', 'rating', 'quality', 'plays_30d', 'votes_30d', 'rank'];

const state = {
  tab: 'all', // 'all' | a site id | 'top' (cross-site ranking from the shared metrics)
  metric: 'plays',
  site: '',
  q: '',
  genre: '',
  sort: 'rank',
  dir: 'asc',
  page: 1,
  reqId: 0,
  current: null,
  currentApp: null,
  genres: [],
  sites: [],
  all: 0,
};

let reload = () => {};
let searchTimer = 0;
const siteName = id => state.sites.find(s => s.id === id)?.label ?? id;

export function readWebParams(params) {
  state.tab = params.get('tab') || params.get('site') || params.get('source') || 'all';
  state.metric = params.get('metric') === 'votes' ? 'votes' : 'plays';
  state.site = state.tab === 'all' || state.tab === 'top' ? '' : state.tab;
  state.q = params.get('q') ?? '';
  state.genre = params.get('genre') ?? '';
  state.sort = params.get('sort') ?? 'rank';
  state.dir = params.get('dir') === 'desc' ? 'desc' : params.get('dir') === 'asc' ? 'asc' : (state.sort === 'rank' || state.sort === 'title' ? 'asc' : 'desc');
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function webParams() {
  const params = new URLSearchParams({ kind: 'web' });
  if (state.tab !== 'all') params.set('tab', state.tab);
  if (state.tab === 'top') {
    params.set('metric', state.metric);
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.page > 1) params.set('page', String(state.page));
    return params;
  }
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
        <label for="webGenre">Thể loại${state.site ? ` · ${esc(siteName(state.site))}` : ''}</label>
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
    if (e.target.id !== 'webGenre') return;
    state.genre = e.target.value;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#webReset')) return;
    state.genre = '';
    state.q = '';
    state.page = 1;
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'webQuery') return;
    state.q = e.target.value;
    state.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reload, 300);
  });
  bar.addEventListener('click', async e => {
    const tab = e.target.closest('[data-web-tab]');
    if (tab) {
      // each site has its own genres and ranks: a tab switch starts a fresh view
      const t = tab.dataset.webTab;
      Object.assign(state, { tab: t, site: t === 'all' || t === 'top' ? '' : t, genre: '', page: 1, sort: 'rank', dir: 'asc' });
      reload();
      return;
    }
    const metric = e.target.closest('[data-web-metric]');
    if (metric) {
      Object.assign(state, { metric: metric.dataset.webMetric, page: 1 });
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
      else [state.sort, state.dir] = [k, k === 'rank' || k === 'title' ? 'asc' : 'desc'];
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
    query.delete('tab');
    if (state.tab === 'top') {
      const [data, list] = await Promise.all([api(`/api/webgames/top?${query}`), api('/api/webgames?site=&page_size=1')]);
      if (reqId !== state.reqId) return;
      state.sites = list.sites ?? [];
      state.all = list.all ?? 0;
      sidebarFilters.hidden = true;
      renderBar(data);
      body.innerHTML = data.rows.length
        ? topHtml(data.rows)
        : '<p class="signal-empty">Chưa có số liệu lượt chơi / phiếu bầu nào khớp. Bấm Làm mới để tải từ CrazyGames, game-analytics.ru…</p>';
      pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
      return;
    }
    query.set('site', state.site);
    const data = await api(`/api/webgames?${query}`);
    if (reqId !== state.reqId) return;
    state.genres = data.genres ?? [];
    state.sites = data.sites ?? [];
    state.all = data.all ?? 0;
    renderSidebar();
    renderBar(data);
    body.innerHTML = data.rows.length
      ? tableHtml(data.rows)
      : '<p class="signal-empty">Chưa có Web Game nào khớp bộ lọc. Bấm Làm mới để tải dữ liệu từ các site game.</p>';
    pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được Web Game: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderBar({ total }) {
  const hadFocus = bar.contains(document.activeElement);
  const tab = (id, label, n) => `<button type="button" class="chip web-tab" data-web-tab="${esc(id)}" aria-pressed="${state.tab === id}"${n === 0 ? ' data-empty="1"' : ''}>${esc(label)}<span class="view-count">(${n.toLocaleString('en-US')})</span></button>`;
  const tabs = [tab('all', 'Tất cả', state.all), ...state.sites.map(s => tab(s.id, s.label, s.count)),
    `<button type="button" class="chip web-tab" data-web-tab="top" aria-pressed="${state.tab === 'top'}" title="Xếp theo số liệu chung của nhiều site (CrazyGames, game-analytics.ru…), so sánh nguồn trong chi tiết">Top theo lượt chơi / phiếu bầu</button>`].join('');
  const metrics = state.tab === 'top' ? `<div class="chip-list signal-filters" role="group" aria-label="Chỉ số xếp hạng">
      <button type="button" class="chip" data-web-metric="plays" aria-pressed="${state.metric === 'plays'}">Lượt chơi</button>
      <button type="button" class="chip" data-web-metric="votes" aria-pressed="${state.metric === 'votes'}">Phiếu bầu</button></div>` : '';
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="webRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} Web Game${state.site ? ` · ${esc(siteName(state.site))}` : state.tab === 'top' ? ' có số liệu' : ''}</h2>
    <div class="chip-list web-tabs" role="group" aria-label="Chế độ xem Web Game">${tabs}</div>
    ${metrics}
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

const num = v => (v == null ? NIL : compact(v));

function tableHtml(rows) {
  const has = k => rows.some(g => g[k] != null);
  const showPlays = has('plays'), showVotes = has('votes'), showRating = has('rating'), showGain = has('gain_30d');
  return `<table class="data-table signal-table steam-table web-table">
    <thead><tr>
      ${sortTh('rank', 'Hạng', 'num')}
      ${sortTh('title', 'Web Game', 'col-game')}
      ${state.site ? '' : '<th scope="col"><span>Site</span></th>'}
      <th scope="col"><span>Thể loại</span></th>
      ${showPlays ? sortTh('plays', 'Lượt chơi', 'num') : ''}
      ${showVotes ? sortTh('votes', 'Bình chọn', 'num') : ''}
      ${showRating ? sortTh('rating', 'Điểm', 'num') : ''}
      ${showGain ? sortTh('gain_30d', '+30 ngày', 'num') : ''}
      ${sortTh('released', 'Phát hành')}
      ${has('updated') ? sortTh('updated', 'Cập nhật') : ''}
      <th scope="col"><span>Tags</span></th>
      <th scope="col"><span>Bản Mobile</span></th>
      <th scope="col"><span>Chơi</span></th>
    </tr></thead>
    <tbody>${rows.map(g => `<tr data-href="#web=${encodeURIComponent(g.id)}">
      <td class="num">${g.rank < 999 ? `#${g.rank}` : NIL}</td>
      <td class="col-game"><div class="game">
        <img class="steam-capsule" src="${esc(safeUrl(g.thumbnail))}" alt="" width="80" height="45" loading="lazy" referrerpolicy="no-referrer">
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#web=${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
          <div class="game-sub"><span class="dev">${esc(g.developer)}</span></div>
        </div>
      </div></td>
      ${state.site ? '' : `<td><span class="badge source-badge" data-source="${esc(g.source)}">${esc(siteName(g.source))}</span></td>`}
      <td>${esc(g.genre)}</td>
      ${showPlays ? `<td class="num">${num(g.plays)}</td>` : ''}
      ${showVotes ? `<td class="num">${num(g.votes)}</td>` : ''}
      ${showRating ? `<td class="num">${g.rating == null ? NIL : esc(g.rating)}</td>` : ''}
      ${showGain ? `<td class="num">${g.gain_30d == null ? NIL : `+${num(g.gain_30d)}`}</td>` : ''}
      <td>${dateCell(g.released)}</td>
      ${has('updated') ? `<td>${dateCell(g.updated)}</td>` : ''}
      <td class="steam-tags">${esc((g.tags ?? []).slice(0, 3).join(' · ')) || NIL}</td>
      <td class="steam-mobiles">${(g.mobiles ?? []).length ? g.mobiles.map(m => `<a class="steam-mobile" href="#app=${m.store}:${encodeURIComponent(m.id)}" title="${esc(m.title)} (${STORE_NAME[m.store]})"><img src="${STORE_LOGO[m.store]}" alt="${STORE_NAME[m.store]}" width="16" height="16"></a>`).join('') : NIL}</td>
      <td>${safeUrl(g.play_url) ? `<a class="ext-pill" href="${esc(safeUrl(g.play_url))}" target="_blank" rel="noopener noreferrer">Mở${icon('external')}</a>` : NIL}</td>
    </tr>`).join('')}</tbody>
  </table>`;
}

// Cross-site ranking: the shared metric (best source per game) + which sites list the game.
function topHtml(rows) {
  const cell = m => (m ? `<td class="num" title="Nguồn: ${esc(siteName(m.source))} · ${esc(m.day)}">${num(m.value)}<small class="metric-src">${esc(siteName(m.source))}</small></td>` : `<td class="num">${NIL}</td>`);
  return `<table class="data-table signal-table steam-table web-table">
    <thead><tr><th scope="col" class="num">#</th><th scope="col" class="col-game">Web Game</th><th scope="col" class="num">Lượt chơi</th><th scope="col" class="num">Phiếu bầu</th><th scope="col" class="num">Điểm</th><th scope="col">Có trên site</th></tr></thead>
    <tbody>${rows.map((g, i) => `<tr${g.web_id ? ` data-href="#web=${encodeURIComponent(g.web_id)}"` : ''}>
      <td class="num">${(state.page - 1) * 50 + i + 1}</td>
      <td class="col-game"><div class="game">
        <img class="steam-capsule" src="${esc(safeUrl(g.icon))}" alt="" width="80" height="45" loading="lazy" referrerpolicy="no-referrer">
        <div class="game-text"><div class="game-head">${g.web_id ? `<a class="game-title" href="#web=${encodeURIComponent(g.web_id)}" title="${esc(g.title)}">${esc(g.title)}</a>` : esc(g.title)}${copyName(g.title)}</div>
        <div class="game-sub"><span class="dev">${esc(g.developer || g.genre || '')}</span></div></div>
      </div></td>
      ${cell(g.metrics.plays)}${cell(g.metrics.votes)}<td class="num">${g.metrics.rating ? esc(g.metrics.rating.value) : NIL}</td>
      <td>${[...new Set(g.sites)].map(s => `<span class="badge source-badge" data-source="${esc(s)}">${esc(siteName(s))}</span>`).join(' ')}</td>
    </tr>`).join('')}</tbody></table>`;
}

function route() {
  const m = location.hash.match(/^#web=(.+)$/);
  if (!m) return;
  open(decodeURIComponent(m[1]));
}

// Other sites that list the same game, with each site's own page and its numbers.
function sitesSection(ref, id) {
  const others = (ref.sites ?? []).filter(s => s.id !== id);
  if (!others.length) return '';
  return `<details class="panel section" open><summary>Cũng có trên ${others.length} site khác</summary><table class="mini-table">
    <thead><tr><th scope="col">Site</th><th scope="col" class="num">Hạng</th><th scope="col" class="num">Lượt chơi</th><th scope="col" class="num">Bình chọn</th><th scope="col">Trang game</th></tr></thead>
    <tbody>${others.map(s => `<tr><td><a href="#web=${encodeURIComponent(s.id)}"><span class="badge source-badge" data-source="${esc(s.source)}">${esc(siteName(s.source))}</span></a></td>
      <td class="num">${s.rank < 999 ? `#${s.rank}` : NIL}</td><td class="num">${num(s.plays)}</td><td class="num">${num(s.votes)}</td>
      <td>${safeUrl(s.store_url || s.play_url) ? `<a href="${esc(safeUrl(s.store_url || s.play_url))}" target="_blank" rel="noopener noreferrer">Mở${icon('external')}</a>` : NIL}</td></tr>`).join('')}</tbody></table></details>`;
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
    const [g, ref] = await Promise.all([api(`/api/webgames/${encodeURIComponent(id)}`), api(`/api/webgames/ref/${encodeURIComponent(id)}`)]);
    if (state.current !== id) return;
    const mine = (ref.sites ?? []).find(s => s.id === id) ?? {};
    const sourceName = siteName(g.source);
    state.currentApp = { title: g.title, detail: { screenshots: g.screenshots ?? [] } };
    const kpi = (label, value) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div></div>`;
    drawerBody.innerHTML = `
      ${g.thumbnail ? `<img class="steam-hero" src="${esc(safeUrl(g.thumbnail))}" alt="${esc(g.title)}" referrerpolicy="no-referrer">` : ''}
      <div class="detail-head">
        <div class="detail-main">
          <div class="detail-title-row">
            <img class="detail-store" src="/img/webgame.svg" alt="Web Game" width="20" height="20">
            <h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(g.title)}</h2>
            ${copyName(g.title)}
          </div>
          <p class="detail-dev">${esc(g.developer || '—')} · ${esc(g.genre)} · ${esc(g.platform)}</p>
          <div class="detail-badges">
            <span class="badge source-badge" data-source="${esc(g.source)}">${esc(sourceName)}</span>
            ${(g.tags ?? []).map(tg => `<span class="badge badge-neutral">${esc(tg)}</span>`).join('')}
          </div>
          <div class="detail-links">
            ${safeUrl(g.play_url) ? `<a href="${esc(safeUrl(g.play_url))}" target="_blank" rel="noopener noreferrer">Chơi / Mở trên ${esc(sourceName)}${icon('external')}</a>` : ''}
            ${safeUrl(g.store_url) && g.store_url !== g.play_url ? `<a href="${esc(safeUrl(g.store_url))}" target="_blank" rel="noopener noreferrer">Trang thông tin${icon('external')}</a>` : ''}
            ${(g.mobiles ?? []).map(m => `<a href="#app=${m.store}:${encodeURIComponent(m.id)}">Bản ${STORE_NAME[m.store]}: ${esc(m.title)}</a>`).join('')}
          </div>
        </div>
      </div>
      <div class="kpis">
        ${kpi('Site', esc(sourceName))}
        ${kpi('Hạng trên site', g.rank < 999 ? `#${g.rank}` : NIL)}
        ${mine.plays != null ? kpi('Lượt chơi', compact(mine.plays)) : ''}
        ${mine.votes != null ? kpi('Bình chọn', compact(mine.votes)) : ''}
        ${mine.rating != null ? kpi('Điểm', esc(mine.rating)) : ''}
        ${kpi('Ngày phát hành', g.released ? esc(g.released) : NIL)}
        ${g.updated ? kpi('Cập nhật gần nhất', `${esc(g.updated)} · ${esc(relativeAge(g.updated))} · Nguồn: ${esc(sourceName)}`) : ''}
      </div>
      <div id="webMedia">${mediaSection(state.currentApp)}</div>
      ${ref.id ? sitesSection(ref, id) : ''}
      ${ref.id ? compareSection(ref, {
        label: m => METRIC_LABEL[m] ?? m, sourceLabel: siteName,
        order: m => { const i = METRIC_ORDER.indexOf(m); return i < 0 ? 99 : i; },
        note: 'Mỗi site tự đếm theo cách riêng: số liệu chỉ để so sánh tương đối, không cộng gộp giữa các site. Nhãn "Ước lượng" là số làm tròn của site.',
      }) : ''}
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== id) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được Web Game</h2><p>${esc(err.message)}</p></div>`;
  }
}
