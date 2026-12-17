// Quảng cáo section: chip tabs per creative type ("Tất cả" + one per type, counts from the server) plus two views,
// "Theo game / nhà quảng cáo" and "Theo nguồn". Search, source/active filters, sort and paging run on the server
// (GET /api/ads, /api/ads/advertisers, /api/ads/sources). A row opens the drawer (#ads=<id>) with the per-source attribution.
import { $, api, compact, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, safeUrl, toast } from './ui.js';

const view = $('#adcreativesView');
view.innerHTML = '<div class="signal-bar" id="adsBar"></div><div class="signal-table-wrap" id="adsBody"></div><div class="pager" id="adsPager"></div>';
const bar = $('#adsBar');
const body = $('#adsBody');
const pager = $('#adsPager');
const sidebar = $('#adcreativesFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const CORE = ['video', 'image', 'playable', 'text']; // always a tab, even at 0; the other types appear once a source has them
const KIND = { exact: 'Chính xác', estimate: 'Ước lượng', band: 'Khoảng' };
const SOURCE_NOTE = {
  'google-ads': 'Không cần key. Dùng RPC JSON của chính trang Ads Transparency; có loại Video / Hình ảnh / Text, không có tên game và lượt hiển thị.',
  'meta-ads': 'Cần META_AD_LIBRARY_TOKEN trong .env (token của tài khoản Facebook đã xác minh danh tính). Chỉ thấy đủ quảng cáo phân phối tại EU/UK; API không cho biết loại mẫu.',
  appgrowing: 'Trả phí. Cần APPGROWING_API_KEY (+ APPGROWING_REGION=cn|global) trong .env; mỗi mẫu trả về tốn 100 điểm. Nguồn duy nhất có nhãn Playable (bản Global).',
};
const PLAYABLE_EMPTY = 'Chưa có mẫu Playable. Google Ads Transparency và Meta Ad Library không gắn nhãn Playable; chỉ AppGrowing Global (trả phí: APPGROWING_API_KEY + APPGROWING_REGION=global) hoặc Apptica cung cấp loại này.';

const state = {
  tab: 'all', // 'all' | a type id | 'advertisers' | 'sources'
  q: '', source: '', advertiser: '', advertiserName: '', active: false,
  sort: 'last_seen', dir: 'desc', page: 1, reqId: 0, current: null,
  types: [], sources: [], all: 0,
};
let reload = () => {};
let searchTimer = 0;
const srcName = id => state.sources.find(s => s.id === id)?.label ?? id;
const typeName = id => state.types.find(t => t.id === id)?.label ?? id;
const isType = t => t !== 'advertisers' && t !== 'sources';

export function readAdsParams(params) {
  state.tab = params.get('tab') || 'all';
  state.q = params.get('q') ?? '';
  state.source = params.get('source') ?? '';
  state.advertiser = params.get('advertiser') ?? '';
  state.active = params.get('active') === '1';
  state.sort = params.get('sort') ?? (state.tab === 'advertisers' ? 'active' : 'last_seen');
  state.dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function adsParams() {
  const p = new URLSearchParams({ kind: 'adcreatives' });
  if (state.tab !== 'all') p.set('tab', state.tab);
  if (state.q.trim()) p.set('q', state.q.trim());
  if (state.source && state.tab !== 'sources') p.set('source', state.source);
  if (state.advertiser) p.set('advertiser', state.advertiser);
  if (state.active && state.tab !== 'sources') p.set('active', '1');
  if (state.tab !== 'sources' && (state.sort !== (state.tab === 'advertisers' ? 'active' : 'last_seen') || state.dir !== 'desc')) { p.set('sort', state.sort); p.set('dir', state.dir); }
  if (state.page > 1) p.set('page', String(state.page));
  return p;
}

function renderSidebar() {
  sidebar.hidden = state.tab === 'sources';
  if (sidebar.hidden) return;
  sidebar.innerHTML = `
    <div class="steam-filter-group">
      <div class="field">
        <label for="adsSource">Nguồn</label>
        <select id="adsSource">
          <option value="">Tất cả nguồn</option>
          ${state.sources.map(s => `<option value="${esc(s.id)}"${state.source === s.id ? ' selected' : ''}>${esc(s.label)} (${s.count.toLocaleString('en-US')})${s.disabled ? ' · thiếu key' : ''}</option>`).join('')}
        </select>
      </div>
      <label class="check"><input type="checkbox" id="adsActive"${state.active ? ' checked' : ''}> Chỉ mẫu đang chạy</label>
      <button type="button" class="btn btn-secondary btn-block" id="adsReset">Xóa bộ lọc Quảng cáo</button>
    </div>`;
}

export function initAds(load) {
  reload = load;
  sidebar.addEventListener('change', e => {
    if (e.target.id === 'adsSource') state.source = e.target.value;
    else if (e.target.id === 'adsActive') state.active = e.target.checked;
    else return;
    state.page = 1;
    reload();
  });
  sidebar.addEventListener('click', e => {
    if (!e.target.closest('#adsReset')) return;
    Object.assign(state, { source: '', advertiser: '', advertiserName: '', active: false, q: '', page: 1 });
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'adsQuery') return;
    state.q = e.target.value;
    state.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reload, 300);
  });
  bar.addEventListener('click', async e => {
    const tab = e.target.closest('[data-ads-tab]');
    if (tab) {
      Object.assign(state, { tab: tab.dataset.adsTab, page: 1, sort: tab.dataset.adsTab === 'advertisers' ? 'active' : 'last_seen', dir: 'desc' });
      reload();
      return;
    }
    if (e.target.closest('#adsClearAdv')) {
      Object.assign(state, { advertiser: '', advertiserName: '', page: 1 });
      reload();
      return;
    }
    const btn = e.target.closest('#adsRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources: ['adcreatives'] }) });
      toast('Đã cập nhật dữ liệu Quảng cáo');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Quảng cáo: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const sortBtn = e.target.closest('[data-ads-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.adsSort;
      if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else [state.sort, state.dir] = [k, k === 'advertiser' || k === 'name' ? 'asc' : 'desc'];
      state.page = 1;
      reload();
      return;
    }
    if (e.target.closest('a, button')) return;
    const adv = e.target.closest('tr[data-adv]');
    if (adv) {
      Object.assign(state, { tab: 'all', advertiser: adv.dataset.adv, advertiserName: adv.dataset.name, page: 1, sort: 'last_seen', dir: 'desc' });
      reload();
      return;
    }
    const row = e.target.closest('tr[data-href]');
    if (row) location.hash = row.dataset.href;
  });
  onPageChange(pager, page => { state.page = page; reload(); });
  drawerBody.addEventListener('click', e => {
    const all = e.target.closest('[data-ads-adv]');
    if (!all) return;
    Object.assign(state, { tab: 'all', advertiser: all.dataset.adsAdv, advertiserName: all.dataset.name, page: 1 });
    dialog.close();
    reload();
  });
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#ads=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

export function resetAds() {
  state.reqId++;
  sidebar.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
  pager.innerHTML = '';
}

export async function loadAds() {
  const reqId = ++state.reqId;
  const params = adsParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const q = new URLSearchParams(params);
    q.delete('kind');
    q.delete('tab');
    q.delete('page');
    if (isType(state.tab) && state.tab !== 'all') q.set('type', state.tab);
    if (state.page > 1) q.set('page', String(state.page));
    if (state.tab === 'advertisers') q.delete('type');
    const chips = new URLSearchParams(q);
    for (const k of ['sort', 'dir', 'page', 'type']) chips.delete(k);
    chips.set('page_size', '1');
    const main = state.tab === 'sources' ? api('/api/ads/sources')
      : state.tab === 'advertisers' ? api(`/api/ads/advertisers?${q}`) : api(`/api/ads?${q}`);
    const [data, head] = await Promise.all([main, api(`/api/ads?${chips}`)]);
    if (reqId !== state.reqId) return;
    state.types = head.types;
    state.sources = head.sources;
    state.all = head.all;
    renderSidebar();
    const total = state.tab === 'sources' ? state.all : data.total;
    renderBar(total);
    if (state.tab === 'sources') {
      body.innerHTML = sourcesHtml(data.sources);
      pager.innerHTML = '';
    } else {
      body.innerHTML = data.rows.length ? (state.tab === 'advertisers' ? advertisersHtml(data.rows) : tableHtml(data.rows)) : emptyHtml();
      pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
    }
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được Quảng cáo: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function emptyHtml() {
  if (state.tab === 'playable' && !state.q && !state.source && !state.advertiser) return `<p class="signal-empty">${esc(PLAYABLE_EMPTY)}</p>`;
  const off = state.sources.filter(s => s.disabled).map(s => s.label);
  if (!state.all) return `<p class="signal-empty">Chưa có dữ liệu quảng cáo. ${isAdmin ? 'Bấm Làm mới để tải từ Google Ads Transparency (không cần key).' : 'Chủ hệ thống cần đồng bộ nguồn Quảng cáo.'}${off.length ? ` Nguồn cần key: ${esc(off.join(', '))}.` : ''}</p>`;
  return `<p class="signal-empty">Không có mẫu quảng cáo nào khớp bộ lọc${isType(state.tab) && state.tab !== 'all' ? ` (${esc(typeName(state.tab))})` : ''}.</p>`;
}

function renderBar(total) {
  const hadFocus = bar.contains(document.activeElement);
  const chip = (id, label, n, title = '') => `<button type="button" class="chip ads-tab" data-ads-tab="${esc(id)}" aria-pressed="${state.tab === id}"${n === 0 ? ' data-empty="1"' : ''}${title ? ` title="${esc(title)}"` : ''}>${esc(label)}${n == null ? '' : `<span class="view-count">(${n.toLocaleString('en-US')})</span>`}</button>`;
  const types = state.types.filter(t => CORE.includes(t.id) || t.count > 0 || state.tab === t.id);
  const tabs = [chip('all', 'Tất cả', state.all), ...types.map(t => chip(t.id, t.label, t.count)),
    chip('advertisers', 'Theo game / nhà quảng cáo', null, 'Nhà quảng cáo xếp theo số mẫu đang chạy, mẫu chạy lâu nhất'),
    chip('sources', 'Theo nguồn', null, 'Trạng thái từng nguồn dữ liệu và key cần thêm')].join('');
  const adv = state.advertiser ? `<button type="button" class="chip" id="adsClearAdv" aria-pressed="true" title="Bỏ lọc nhà quảng cáo">Nhà quảng cáo: ${esc(state.advertiserName || state.advertiser)} ✕</button>` : '';
  const title = state.tab === 'advertisers' ? `${total.toLocaleString('en-US')} nhà quảng cáo` : state.tab === 'sources' ? `${state.sources.length} nguồn quảng cáo` : `${total.toLocaleString('en-US')} mẫu quảng cáo${isType(state.tab) && state.tab !== 'all' ? ` · ${esc(typeName(state.tab))}` : ''}`;
  bar.innerHTML = `<h2 class="results-title">${title}</h2>
    <div class="chip-list ads-tabs" role="group" aria-label="Loại mẫu quảng cáo">${tabs}${adv}</div>
    ${isAdmin ? '<button type="button" class="btn btn-secondary" id="adsRefresh">Làm mới</button>' : ''}
    ${state.tab === 'sources' ? '' : `<input class="table-search" id="adsQuery" type="search" placeholder="Tìm nhà quảng cáo, game, nội dung..." aria-label="Tìm quảng cáo" autocomplete="off" value="${esc(state.q)}">`}`;
  if (hadFocus && $('#adsQuery')) {
    const q = $('#adsQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

function sortTh(key, label, cls = '') {
  const active = state.sort === key;
  const ariaSort = active ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col"${cls ? ` class="${cls}"` : ''}${ariaSort}><button type="button" class="sort-btn" data-ads-sort="${key}">${esc(label)}${icon(active ? (state.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
}

const thumb = (a, cls = 'ads-thumb') => (safeUrl(a.thumb_url)
  ? `<img class="${cls}" src="${esc(safeUrl(a.thumb_url))}" alt="" loading="lazy" referrerpolicy="no-referrer">`
  : `<span class="${cls} ads-thumb-empty" title="Nguồn không cung cấp ảnh xem trước">${esc(typeName(a.type))}</span>`);
const srcBadge = id => `<span class="badge source-badge" data-source="${esc(id)}">${esc(srcName(id))}</span>`;
const impCell = a => (a.impressions_label ? `<span title="${esc(KIND[a.impressions_kind] ?? '')}">${a.impressions_kind === 'estimate' ? '~' : ''}${esc(a.impressions_label)}</span>` : NIL);

function tableHtml(rows) {
  const hasImp = rows.some(r => r.impressions != null);
  return `<table class="data-table signal-table ads-table">
    <thead><tr>
      ${sortTh('advertiser', 'Mẫu quảng cáo', 'col-game')}
      <th scope="col"><span>Loại</span></th>
      <th scope="col"><span>Nguồn</span></th>
      ${sortTh('first_seen', 'Bắt đầu')}
      ${sortTh('last_seen', 'Thấy gần nhất')}
      ${sortTh('days', 'Ngày chạy', 'num')}
      ${hasImp ? sortTh('impressions', 'Lượt hiển thị', 'num') : ''}
      <th scope="col"><span>Xem</span></th>
    </tr></thead>
    <tbody>${rows.map(a => `<tr data-href="#ads=${encodeURIComponent(a.id)}">
      <td class="col-game"><div class="game">
        ${thumb(a)}
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#ads=${encodeURIComponent(a.id)}" title="${esc(a.advertiser)}">${esc(a.advertiser || NIL)}</a>${a.advertiser ? copyName(a.advertiser) : ''}</div>
          <div class="game-sub"><span class="dev">${esc(a.game || a.text.split('\n')[0].slice(0, 80))}</span></div>
        </div>
      </div></td>
      <td><span class="badge badge-neutral">${esc(typeName(a.type))}</span></td>
      <td>${srcBadge(a.source)}</td>
      <td>${dateCell(a.first_seen)}</td>
      <td>${dateCell(a.last_seen)}${a.active ? ' <span class="badge ads-active">Đang chạy</span>' : ''}</td>
      <td class="num">${a.days_running == null ? NIL : a.days_running.toLocaleString('en-US')}</td>
      ${hasImp ? `<td class="num">${a.impressions == null ? NIL : impCell(a)}</td>` : ''}
      <td>${safeUrl(a.page_url) ? `<a class="ext-pill" href="${esc(safeUrl(a.page_url))}" target="_blank" rel="noopener noreferrer">Mở${icon('external')}</a>` : NIL}</td>
    </tr>`).join('')}</tbody></table>`;
}

function advertisersHtml(rows) {
  const mix = t => Object.entries(t).map(([k, n]) => `${esc(typeName(k))} ${n.toLocaleString('en-US')}`).join(' · ');
  return `<table class="data-table signal-table ads-table">
    <thead><tr>
      ${sortTh('name', 'Nhà quảng cáo / game', 'col-game')}
      ${sortTh('creatives', 'Mẫu', 'num')}
      ${sortTh('active', 'Đang chạy', 'num')}
      ${sortTh('longest', 'Chạy lâu nhất (ngày)', 'num')}
      <th scope="col"><span>Theo loại</span></th>
      <th scope="col"><span>Nguồn</span></th>
      ${sortTh('last_seen', 'Thấy gần nhất')}
    </tr></thead>
    <tbody>${rows.map(r => `<tr data-adv="${esc(r.key)}" data-name="${esc(r.name)}" title="Xem các mẫu của nhà quảng cáo này">
      <td class="col-game"><div class="game-text">
        <div class="game-head"><span class="game-title">${esc(r.name)}</span>${copyName(r.name)}</div>
        ${r.games.length ? `<div class="game-sub"><span class="dev">${esc(r.games.join(' · '))}</span></div>` : ''}
      </div></td>
      <td class="num">${r.creatives.toLocaleString('en-US')}</td>
      <td class="num">${r.active ? compact(r.active) : NIL}</td>
      <td class="num">${r.longest == null ? NIL : `${r.longest.toLocaleString('en-US')}${r.longest_id ? ` <a href="#ads=${encodeURIComponent(r.longest_id)}" title="Mở mẫu chạy lâu nhất">↗</a>` : ''}`}</td>
      <td>${mix(r.types) || NIL}</td>
      <td>${r.sources.map(srcBadge).join(' ')}</td>
      <td>${dateCell(r.last_seen)}</td>
    </tr>`).join('')}</tbody></table>`;
}

function sourcesHtml(rows) {
  const status = s => (s.disabled ? '<span class="badge badge-neutral">Thiếu key</span>'
    : !s.last_run ? '<span class="badge badge-neutral">Chưa chạy</span>'
      : s.last_run.ok ? '<span class="badge ads-active">Đang bật</span>' : '<span class="badge badge-warn">Lỗi</span>');
  return `<table class="data-table signal-table ads-table">
    <thead><tr><th scope="col" class="col-game"><span>Nguồn</span></th><th scope="col"><span>Trạng thái</span></th><th scope="col" class="num"><span>Mẫu</span></th><th scope="col" class="num"><span>Nhà QC</span></th><th scope="col" class="num"><span>Đang chạy</span></th>
      <th scope="col"><span>Theo loại</span></th><th scope="col"><span>Lần chạy cuối</span></th><th scope="col"><span>Ghi chú / key cần thêm</span></th></tr></thead>
    <tbody>${rows.map(s => `<tr>
      <td class="col-game">${srcBadge(s.id)}</td>
      <td>${status(s)}</td>
      <td class="num">${s.creatives.toLocaleString('en-US')}</td><td class="num">${s.advertisers.toLocaleString('en-US')}</td><td class="num">${s.active.toLocaleString('en-US')}</td>
      <td>${Object.entries(s.types).map(([k, n]) => `${esc(typeName(k))} ${n.toLocaleString('en-US')}`).join(' · ') || NIL}</td>
      <td>${s.last_run ? `${dateCell(s.last_run.at.slice(0, 10))}${s.last_run.error ? `<div class="metric-src">${esc(s.last_run.error)}</div>` : ''}` : NIL}</td>
      <td class="ads-note">${esc(SOURCE_NOTE[s.id] ?? '')}${s.needsKey ? ` <code>${esc(s.needsKey.join(' + '))}</code>` : ''}</td>
    </tr>`).join('')}</tbody></table>`;
}

function route() {
  const m = location.hash.match(/^#ads=(.+)$/);
  if (m) open(decodeURIComponent(m[1]));
}

async function open(id) {
  state.current = id;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = 'Chi tiết mẫu quảng cáo';
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    const a = await api(`/api/ads/${encodeURIComponent(id)}`);
    if (state.current !== id) return;
    const kpi = (label, value) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div></div>`;
    const tot = a.advertiser_totals;
    drawerBody.innerHTML = `
      <div class="ads-hero">${thumb(a, 'ads-hero-img')}</div>
      <div class="detail-head"><div class="detail-main">
        <div class="detail-title-row"><h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(a.advertiser || 'Không rõ nhà quảng cáo')}</h2>${a.advertiser ? copyName(a.advertiser) : ''}</div>
        <p class="detail-dev">${esc(a.game || '')}</p>
        <div class="detail-badges">
          <span class="badge badge-neutral">${esc(typeName(a.type))}</span>${srcBadge(a.source)}${a.active ? ' <span class="badge ads-active">Đang chạy</span>' : ''}
          ${a.media.map(m => `<span class="badge badge-neutral">${esc(m)}</span>`).join('')}
        </div>
        <div class="detail-links">
          ${safeUrl(a.page_url) ? `<a href="${esc(safeUrl(a.page_url))}" target="_blank" rel="noopener noreferrer">Xem trên ${esc(srcName(a.source))}${icon('external')}</a>` : ''}
          ${safeUrl(a.landing_url) ? `<a href="${esc(safeUrl(a.landing_url))}" target="_blank" rel="noopener noreferrer">Trang đích / store${icon('external')}</a>` : ''}
          ${a.advertiser_key ? `<button type="button" class="btn btn-secondary" data-ads-adv="${esc(a.advertiser_key)}" data-name="${esc(a.advertiser)}">Xem ${tot.creatives.toLocaleString('en-US')} mẫu của nhà quảng cáo này</button>` : ''}
        </div>
      </div></div>
      <div class="kpis">
        ${kpi('Loại mẫu', esc(typeName(a.type)))}
        ${kpi('Bắt đầu chạy', a.first_seen ? esc(a.first_seen) : NIL)}
        ${kpi('Thấy gần nhất', a.last_seen ? esc(a.last_seen) : NIL)}
        ${kpi('Số ngày chạy', a.days_running == null ? NIL : a.days_running.toLocaleString('en-US'))}
        ${a.impressions_label ? kpi('Lượt hiển thị', `${esc(a.impressions_label)} · ${esc(KIND[a.impressions_kind] ?? '')}`) : ''}
        ${kpi('Mẫu của nhà QC', `${tot.creatives.toLocaleString('en-US')} (${tot.active.toLocaleString('en-US')} đang chạy)`)}
      </div>
      ${a.text ? `<details class="panel section" open><summary>Nội dung quảng cáo</summary><p class="desc">${esc(a.text).replace(/\n/g, '<br>')}</p></details>` : ''}
      ${a.regions.length ? `<details class="panel section"><summary>Khu vực</summary><p class="desc">${esc(a.regions.join(', '))}</p></details>` : ''}
      <details class="panel section" open><summary>Nguồn dữ liệu</summary><table class="mini-table">
        <thead><tr><th scope="col">Nguồn</th><th scope="col">Đọc lúc</th><th scope="col">Ghi chú</th></tr></thead>
        <tbody><tr><td>${srcBadge(a.source)}</td><td>${esc((a.fetched_at ?? '').slice(0, 10))}</td><td class="ads-note">${esc(SOURCE_NOTE[a.source] ?? '')}</td></tr></tbody></table>
        <p class="metric-src">Ngày bắt đầu / gần nhất là ngày nguồn báo; thumbnail và link dẫn thẳng về nguồn, AppPulse không tải file media.${tot.sources.length > 1 ? ` Nhà quảng cáo này cũng có mẫu từ: ${esc(tot.sources.map(srcName).join(', '))}.` : ''}</p>
      </details>`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== id) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được mẫu quảng cáo</h2><p>${esc(err.message)}</p></div>`;
  }
}
