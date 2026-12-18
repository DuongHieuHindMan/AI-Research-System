// Steam section: chip sub-tabs per list/source (Tất cả, Most Played, CCU live, Top Sellers, New & Trending, SteamSpy ...) and
// "Top ước lượng" (games ranked by a third party's copies-sold / revenue estimate, every source side by side).
// Data: GET /api/steam?tab=<id>, GET /api/steam/top, GET /api/steam/ref/:id (per-source numbers for the compare drawer).
import { $, api, compact, copyName, COUNTRY_NAMES, dateCell, esc, flagUrl, full, icon, isAdmin, money, NIL, onPageChange, pagerHtml, relativeAge, safeUrl, STORE_NAME, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';
import { compareSection } from './generic-ui.js';
import { versionCells, versionHeads } from './app-versions.js';

const view = $('#steamView');
const bar = $('#steamBar');
const body = $('#steamBody');
const pager = $('#steamPager');
const sidebarFilters = $('#steamFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const REF_NOTE = 'Steam không công bố số bản bán, doanh thu hay lượt sở hữu của từng game: các số có nhãn Ước lượng hoặc Khoảng là ước lượng của bên thứ ba (Gamalytic, gamedata.live, Markan, SteamSpy), có sai số lớn, chỉ để tham khảo. CCU, hạng và giá là số Steam công bố.';
const TOP_SOURCES = { gamalytic: 'Gamalytic', markan: 'Markan' }; // gamedata.live pages need the site's own slug: linked from the drawer
const BY = { copies: 'Số bản bán', revenue: 'Doanh thu' };

const state = {
  tab: 'all',   // 'all' | a list id from the server | 'top'
  by: 'copies', // 'copies' | 'revenue' (the top tab)
  q: '',
  tag: '',
  tone: '',
  sort: '',     // '' = the tab's own order (list rank; CCU for the whole catalog)
  dir: 'desc',
  page: 1,
  reqId: 0,
  current: null,
  currentApp: null,
  tags: [],
  tabs: [],
  estimates: { copies: 0, revenue: 0 },
};

let reload = () => {};

export function readSteamParams(params) {
  state.tab = params.get('tab') ?? 'all';
  state.by = params.get('by') === 'revenue' ? 'revenue' : 'copies';
  state.q = params.get('q') ?? '';
  state.tag = params.get('tag') ?? '';
  state.tone = params.get('tone') ?? '';
  state.sort = params.get('sort') ?? '';
  state.dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function steamParams() {
  const params = new URLSearchParams({ kind: 'steam' });
  if (state.tab !== 'all') params.set('tab', state.tab);
  if (state.tab === 'top') {
    if (state.by !== 'copies') params.set('by', state.by);
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.page > 1) params.set('page', String(state.page));
    return params;
  }
  if (state.tag) params.set('tag', state.tag);
  if (state.tone) params.set('tone', state.tone);
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.sort) {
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
    if (e.target.id === 'steamTag') state.tag = e.target.value;
    else if (e.target.id === 'steamTone') state.tone = e.target.value;
    else return;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#steamReset')) return;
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
    const tab = e.target.closest('[data-steam-tab]');
    const by = e.target.closest('[data-steam-by]');
    if (tab || by) {
      if (tab) Object.assign(state, { tab: tab.dataset.steamTab, sort: '', dir: 'desc' });
      else state.by = by.dataset.steamBy;
      state.page = 1;
      body.innerHTML = '';
      reload();
      return;
    }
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
      toast('Đã cập nhật dữ liệu Steam');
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
      else [state.sort, state.dir] = [k, ['rank', 'title'].includes(k) ? 'asc' : 'desc'];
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
    const top = state.tab === 'top';
    if (top) query.delete('tab'); else query.set('tab', state.tab);
    const data = await api(top ? `/api/steam/top?${query}` : `/api/steam?${query}`);
    if (reqId !== state.reqId) return;
    state.tabs = data.tabs ?? [];
    state.estimates = data.estimates ?? state.estimates;
    if (top) {
      sidebarFilters.hidden = true;
    } else {
      state.tags = data.tags ?? [];
      renderSidebar();
    }
    renderBar(data);
    body.innerHTML = data.rows.length
      ? (top ? topHtml(data) : tableHtml(data.rows, data))
      : `<p class="signal-empty">${top ? 'Chưa có ước lượng số bản bán nào. Bấm Làm mới để tải Gamalytic, gamedata.live và Markan.' : 'Không có game Steam nào khớp bộ lọc (hoặc danh sách này chưa được đồng bộ: bấm Làm mới).'}</p>`;
    for (const img of body.querySelectorAll('img.steam-capsule')) img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true }); // newest apps have no image at the id-only path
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
  const top = state.tab === 'top';
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="steamRefresh" title="Đồng bộ mọi nguồn Steam (vài phút; SteamSpy catalog đọc dần vài trang mỗi lần)">Làm mới</button>' : '';
  const chip = (attr, id, label, n, on, title) => `<button type="button" class="chip" data-steam-${attr}="${esc(id)}" aria-pressed="${on}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}${n == null ? '' : `<span class="view-count">(${n.toLocaleString('en-US')})</span>`}</button>`;
  const tabs = [...state.tabs.map(t => chip('tab', t.id, t.label, t.count, state.tab === t.id, t.note)),
    chip('tab', 'top', 'Top ước lượng doanh thu / số bản', state.estimates.copies, top, 'Xếp theo ước lượng bán của bên thứ ba: Gamalytic, gamedata.live, Markan')].join('');
  const by = top ? `<div class="chip-list signal-filters" role="group" aria-label="Xếp theo">${['copies', 'revenue'].map(k => chip('by', k, BY[k], state.estimates[k], state.by === k)).join('')}</div>` : '';
  const note = state.tabs.find(t => t.id === state.tab)?.note;
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game Steam${top ? ` · xếp theo ${BY[state.by].toLowerCase()} (ước lượng)` : ''}</h2>
    <div class="chip-list" role="group" aria-label="Danh sách Steam">${tabs}</div>
    ${by}
    ${note ? `<p class="hint">${esc(note)}</p>` : ''}
    ${refreshBtn}
    <input class="table-search" id="steamQuery" type="search" placeholder="Tìm game Steam hoặc studio..." aria-label="Tìm game Steam" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#steamQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

const isList = () => state.tab !== 'all' && state.tab !== 'top';
// What the table is sorted by when the user has not picked a column: the list's own rank, or CCU for the whole catalog.
const sortKey = () => state.sort || (isList() ? 'rank' : 'ccu');
const sortDir = () => (state.sort ? state.dir : (isList() ? 'asc' : 'desc'));

function sortTh(key, label, cls = '') {
  const active = sortKey() === key;
  const ariaSort = active ? ` aria-sort="${sortDir() === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls ? ` class="${cls}"` : ''}${ariaSort}><button type="button" class="sort-btn" data-steam-sort="${key}">${esc(label)}${icon(active ? (sortDir() === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
}

const priceCell = g => (g.price
  ? (g.discount_pct > 0 && g.base_price > g.price ? `<span class="price-sale">$${g.price.toFixed(2)}</span> <span class="badge badge-discount">-${g.discount_pct}%</span>` : `$${g.price.toFixed(2)}`)
  : 'Miễn phí');
const srcName = (id, sources) => sources?.[id] ?? id;
const gameCell = g => `<td class="col-game"><div class="game">
        <img class="steam-capsule" src="${esc(safeUrl(g.capsule))}" alt="" width="80" height="30" loading="lazy">
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#steam=${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
          <div class="game-sub"><span class="dev">${esc(g.developer)}</span></div>
        </div>
      </div></td>`;
// New & Trending: the reasons the server measured (repo.js trendReasons) as badges, strongest first. Steam itself gives none.
const TREND_NOTE = 'Steam không công bố lý do: New & Trending là bảng Steam tự xếp các game mới ra mắt theo độ phổ biến (doanh số, người chơi). Các nhãn dưới đây là tín hiệu AppPulse đo được.';
const ddmm = day => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : '');
const ago = d => (d === 0 ? 'hôm nay' : `${d} ngày trước`);
function reasonText(r) {
  switch (r.kind) {
    case 'list': return [`${r.label} #${r.rank}`, `Cùng lúc nằm trong bảng ${r.label} của Steam, hạng #${r.rank}`, true];
    case 'entered': return ['Mới vào bảng', `Chưa có trong New & Trending ngày ${ddmm(r.since)}`, true];
    case 'climb': return [`Lên ${r.by} hạng`, `Thăng ${r.by} hạng so với ngày ${ddmm(r.since)}`, true];
    case 'ccu_up': return [`CCU +${r.pct}%`, `Người chơi đồng thời ${full(r.from)} → ${full(r.to)} trong ${r.days} ngày`, true];
    case 'ccu': return [`${compact(r.ccu)} người chơi`, `CCU hiện tại ${full(r.ccu)} (chưa đủ lịch sử để đo mức tăng)`, r.ccu >= 10000];
    case 'reviews_up': return [`+${compact(r.added)} đánh giá`, `Thêm ${full(r.added)} đánh giá Steam trong ${r.days} ngày`, true];
    case 'acclaim': return [r.summary, `Đánh giá Steam: ${r.summary} · ${full(r.count)} đánh giá`, false];
    case 'new': return [`Ra mắt ${ago(r.days)}`, `Phát hành ${r.released}`, false];
    case 'update': return [`Cập nhật ${ago(r.days)}`, `Steam News: “${r.title ?? ''}”`, false];
    case 'sale': return [`Giảm giá -${r.pct}%`, `Đang giảm ${r.pct}% trên Steam Store (Mỹ)`, false];
    default: return null;
  }
}
const reasonBadges = reasons => {
  const shown = (reasons ?? []).map(reasonText).filter(Boolean);
  return shown.length
    ? `<div class="steam-why-list">${shown.map(([text, title, hot]) => `<span class="badge ${hot ? 'badge-hot' : 'badge-neutral'}" title="${esc(title)}">${esc(text)}</span>`).join('')}</div>`
    : '<span class="steam-why-empty" title="Chưa có tín hiệu nào AppPulse đo được: Steam xếp game này theo dữ liệu nội bộ (doanh số, wishlist, người chơi)">Chưa đủ dữ liệu</span>';
};
const reviewCell = g => `<td><span class="steam-review" data-tone="${esc(g.review_tone)}">${esc(g.review_summary)}</span><span class="steam-review-count">${full(g.review_count)} đánh giá</span></td>`;

function tableHtml(rows, { sources }) {
  const list = isList();
  const why = state.tab === 'trending';
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      ${list ? sortTh('rank', 'Hạng', 'num') : ''}
      ${sortTh('title', 'Game', 'col-game')}
      ${why ? `<th scope="col" class="steam-why" title="${esc(TREND_NOTE)}"><span>Vì sao trending</span></th>` : ''}
      <th scope="col"><span>Tags</span></th>
      ${sortTh('price', 'Giá', 'num')}
      ${sortTh('reviews', 'Đánh giá', '')}
      ${sortTh('ccu', 'CCU', 'num')}
      ${sortTh('owners', 'Lượt sở hữu', 'num')}
      ${sortTh('copies', 'Số bản bán', 'num')}
      ${sortTh('revenue', 'Doanh thu ước tính', 'num')}
      ${sortTh('released', 'Phát hành')}
      ${sortTh('updated', 'Cập nhật')}
      <th scope="col"><span>SteamDB</span></th>
      ${versionHeads()}
    </tr></thead>
    <tbody>${rows.map(g => `<tr data-href="#steam=${encodeURIComponent(g.id)}">
      ${list ? `<td class="num">#${g.rank}</td>` : ''}
      ${gameCell(g)}
      ${why ? `<td class="steam-why">${reasonBadges(g.reasons)}</td>` : ''}
      <td class="steam-tags">${esc((g.tags ?? []).slice(0, 4).join(' · ')) || NIL}</td>
      <td class="num">${priceCell(g)}</td>
      ${reviewCell(g)}
      <td class="num"${g.ccu_src ? ` title="Nguồn: ${esc(srcName(g.ccu_src, sources))}"` : ''}>${g.ccu ? compact(g.ccu) : NIL}</td>
      <td class="num" data-field="downloads" title="Nguồn: SteamSpy (khoảng sở hữu, lấy điểm giữa) · ước lượng của bên thứ ba">${g.owners_est ? `<i class="metric-estimate">~${compact(g.owners_est)}</i>` : NIL}</td>
      <td class="num" data-field="downloads"${g.copies_src ? ` title="Nguồn: ${esc(srcName(g.copies_src, sources))} · ước lượng của bên thứ ba, chỉ để tham khảo"` : ''}>${g.copies_est ? `<i class="metric-estimate">~${compact(g.copies_est)}</i><small class="metric-src">${esc(srcName(g.copies_src, sources))}</small>` : NIL}</td>
      <td class="num" data-field="revenue" title="Rất thô: lượt sở hữu × giá × 0.65 (game miễn phí: CCU × 450). Xem Top ước lượng để có số của bên phân tích.">${g.revenue_est ? `<i class="metric-estimate">~${money(g.revenue_est)}</i>` : NIL}</td>
      <td>${dateCell(g.released)}</td>
      <td${g.updated_title ? ` title="Nguồn: Steam News · ${esc(g.updated_title)}"` : ''}>${dateCell(g.updated)}</td>
      <td><a class="ext-pill" href="https://steamdb.info/app/${encodeURIComponent(g.id)}/charts/" target="_blank" rel="noopener noreferrer" title="Xem biểu đồ CCU & giá trên SteamDB">SteamDB${icon('external')}</a></td>
      ${versionCells(g.mobiles)}
    </tr>`).join('')}</tbody>
  </table>
  <p class="hint panel-note">${why ? `${esc(TREND_NOTE)} Xanh: tín hiệu mạnh (nằm trong bảng khác, thăng hạng, CCU/đánh giá tăng trong 7 ngày); xám: bối cảnh (mới ra mắt, vừa cập nhật, giảm giá). ` : ''}Số bản bán, lượt sở hữu và doanh thu là ước lượng của bên thứ ba (nguồn ghi dưới số hoặc trong tooltip), không phải số Steam công bố.</p>`;
}

// One estimate cell of the top view: '~367.9M' (a point estimate) or '~1M–9M' (a range), with the source's day in the tooltip.
function estCell(e, key, sources) {
  const v = key === 'copies' ? e?.copies : (key === 'revenue' ? e?.revenue : e?.revenue_net);
  if (v == null) return `<td class="num">${NIL}</td>`;
  const text = Array.isArray(v) ? `${compact(v[0])}–${compact(v[1])}` : compact(v);
  const money_ = key !== 'copies';
  return `<td class="num" title="Nguồn: ${esc(srcName(e.source, sources))} · ${esc(e.day ?? '')} · ước lượng của bên thứ ba${key === 'revenue_net' ? ' (doanh thu ròng)' : money_ ? ' (doanh thu gộp)' : ''}"><i class="metric-estimate">~${money_ ? '$' : ''}${text}</i></td>`;
}

function topHtml({ rows, sources, page, pageSize }) {
  const revenue = state.by === 'revenue';
  const cols = revenue ? [['gamedata', 'revenue', 'gamedata.live (gộp)'], ['markan', 'revenue_net', 'Markan (ròng)']] : [['gamalytic', 'copies', 'Gamalytic'], ['gamedata', 'copies', 'gamedata.live'], ['markan', 'copies', 'Markan']];
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      <th scope="col" class="num"><span>#</span></th>
      <th scope="col" class="col-game"><span>Game</span></th>
      <th scope="col" class="num"><span>Giá</span></th>
      <th scope="col" class="num"><span>CCU</span></th>
      <th scope="col" class="num"><span>${revenue ? 'Doanh thu (xếp hạng)' : 'Số bản (xếp hạng)'}</span></th>
      ${cols.map(([, , label]) => `<th scope="col" class="num"><span>${esc(label)}</span></th>`).join('')}
      <th scope="col"><span>Trang nguồn</span></th>
    </tr></thead>
    <tbody>${rows.map((g, i) => `<tr data-href="#steam=${encodeURIComponent(g.id)}">
      <td class="num">${(page - 1) * pageSize + i + 1}</td>
      ${gameCell(g)}
      <td class="num">${g.price ? `$${g.price.toFixed(2)}` : 'Miễn phí'}</td>
      <td class="num">${g.ccu ? compact(g.ccu) : NIL}</td>
      <td class="num" title="Nguồn: ${esc(srcName(g.value_src, sources))} · ước lượng của bên thứ ba, chỉ để tham khảo"><i class="metric-estimate">~${revenue ? '$' : ''}${compact(g.value)}</i><small class="metric-src">${esc(srcName(g.value_src, sources))}</small></td>
      ${cols.map(([src, key]) => estCell(g.estimates.find(e => e.source === src), key, sources)).join('')}
      <td>${Object.entries(TOP_SOURCES).filter(([s]) => g.estimates.some(e => e.source === s)).map(([s, name]) => `<a class="ext-pill" href="${esc(safeUrl(topLink(s, g.id)))}" target="_blank" rel="noopener noreferrer">${esc(name)}${icon('external')}</a>`).join(' ') || NIL}</td>
    </tr>`).join('')}</tbody>
  </table>
  <p class="hint panel-note">${REF_NOTE} Hạng theo nguồn có số tốt nhất: ${revenue ? 'gamedata.live > Markan' : 'Gamalytic > Markan > gamedata.live'}; các cột bên cạnh là số của từng nguồn để so sánh. Doanh thu gộp (gamedata.live) và ròng (Markan) không cùng một thước đo.</p>`;
}
const topLink = (src, id) => ({ gamalytic: `https://gamalytic.com/game/${id}`, markan: `https://markan.games/games/${id}/` })[src];

// Links to the app's page on each source that has one (the stored link when the source's page cannot be derived from the appid).
function sourceLinks(ref) {
  const links = ref?.extra?.links ?? {};
  return ['steamspy', 'gamalytic', 'markan', 'gamedata', 'steam-charts'].filter(s => links[s] && safeUrl(links[s]))
    .map(s => `<a href="${esc(safeUrl(links[s]))}" target="_blank" rel="noopener noreferrer">${esc(ref.sources?.[s] ?? s)}${icon('external')}</a>`).join('');
}

// 'So sánh nguồn': every metric of every source for one app (GET /api/steam/ref/:id), '' when no source has numbers for it.
function refSection(ref) {
  if (!ref?.history?.length) return '';
  return compareSection(ref, {
    label: m => ref.labels?.[m] ?? m, sourceLabel: s => ref.sources?.[s] ?? s, title: 'So sánh nguồn',
    order: m => (/^ccu|^rank_/.test(m) ? 0 : /^(copies|revenue|owners)/.test(m) ? 1 : 2), note: REF_NOTE,
  });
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
  $('#drawerLabel').textContent = 'Chi tiết game Steam';
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    // The compare section is an extra: the detail still shows when it cannot be read.
    const [g, ref] = await Promise.all([api(`/api/steam/${encodeURIComponent(id)}`), api(`/api/steam/ref/${encodeURIComponent(id)}`).catch(() => null)]);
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
            ${sourceLinks(ref)}
            ${(g.mobiles ?? []).map(m => `<a href="#app=${m.store}:${encodeURIComponent(m.id)}">Bản ${STORE_NAME[m.store]}: ${esc(m.title)}</a>`).join('')}
          </div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">CCU (live hoặc đỉnh gần nhất)</div><div class="kpi-value">${full(g.ccu)}</div></div>
        <div class="kpi" data-field="revenue"><div class="kpi-label">Doanh thu ước tính</div><div class="kpi-value">${money(g.revenue_est)}</div></div>
        <div class="kpi" data-field="downloads"><div class="kpi-label">Lượt sở hữu</div><div class="kpi-value">${compact(g.owners_est)}</div></div>
        <div class="kpi"><div class="kpi-label">Đánh giá Steam</div><div class="kpi-value"><span class="steam-review" data-tone="${esc(g.review_tone)}">${esc(g.review_summary)}</span></div><div class="kpi-note">${full(g.review_count)} đánh giá</div></div>
        <div class="kpi"><div class="kpi-label">Giá</div><div class="kpi-value">${g.price ? `$${g.price.toFixed(2)}` : 'Miễn phí'}</div></div>
        <div class="kpi"><div class="kpi-label">Ngày phát hành</div><div class="kpi-value">${g.released ? esc(g.released) : NIL}</div><div class="kpi-note">${esc(relativeAge(g.released))}</div></div>
        ${g.updated ? `<div class="kpi"><div class="kpi-label">Cập nhật gần nhất</div><div class="kpi-value">${esc(g.updated)}</div><div class="kpi-note">${esc(relativeAge(g.updated))} · ${safeUrl(g.updated_url) ? `<a href="${esc(safeUrl(g.updated_url))}" target="_blank" rel="noopener noreferrer">Steam News: “${esc(g.updated_title)}”${icon('external')}</a>` : `Steam News: “${esc(g.updated_title)}”`}</div></div>` : ''}
      </div>
      ${g.trend ? `<section class="section"><h3>Vì sao đang trending · New &amp; Trending #${g.trend.rank}</h3><div class="panel steam-why-panel">${reasonBadges(g.trend.reasons)}<p class="hint">${esc(TREND_NOTE)}</p></div></section>` : ''}
      <div id="steamMedia">${mediaSection(state.currentApp)}</div>
      ${ranks}
      ${refSection(ref)}
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== id) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được game Steam</h2><p>${esc(err.message)}</p></div>`;
  }
}
