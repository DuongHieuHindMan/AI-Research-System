// Trend Radar: keywords trending on several platforms at once, scored by coverage x momentum / (1 + supply in our game catalogs).
// Chip tabs like Web/Console: "Cơ hội" (default), "Đa nền tảng", one per source, plus the YouTube gaming video list.
// Data: GET /api/trends/radar, /api/trends/term (drawer history + matching games), /api/trends/suggest (autocomplete, on demand).
import { $, api, compact, copyName, COUNTRY_NAMES, esc, flagUrl, icon, isAdmin, NIL, onPageChange, pagerHtml, safeUrl, STORE_NAME, toast } from './ui.js';
import { sparkline } from './generic-ui.js';

const view = $('#trendsView');
const bar = $('#trendsBar');
const body = $('#trendsBody');
const pager = $('#trendsPager');
const sidebarFilters = $('#trendsFilters');
const dialog = $('#drawer');
const drawerBody = $('#drawerBody');

const state = {
  tab: 'opportunity', // 'opportunity' | 'cross' | a source id | 'video' (YouTube gaming videos)
  geo: '',
  topic: 'all', // 'all' | 'game'
  days: 1,
  q: '',
  page: 1,
  reqId: 0,
  current: null,
  data: { sources: [], geos: [], counts: {}, formula: '' },
  videos: 0,
};

let reload = () => {};
let searchTimer = 0;
const sourceName = id => state.data.sources.find(s => s.id === id)?.label ?? id;
const geoName = g => (g === 'WW' ? 'Toàn cầu' : `${g} · ${COUNTRY_NAMES[g.toLowerCase()] ?? ''}`.replace(/ · $/, ''));
const geoChip = g => (g === 'WW' ? '<span class="badge badge-neutral">WW</span>'
  : `<span class="steam-country"><img class="steam-flag" src="${esc(flagUrl(g))}" alt="" width="16" height="12">${esc(g)}</span>`);

export function readTrendsParams(params) {
  const tab = params.get('tab');
  state.tab = tab === 'google' ? 'google-trends' : tab || 'opportunity';
  state.geo = (params.get('geo') ?? '').toUpperCase();
  state.topic = params.get('topic') === 'game' ? 'game' : 'all';
  state.days = params.get('days') === '7' ? 7 : 1;
  state.q = params.get('q') ?? '';
  state.page = Math.max(1, Number(params.get('page')) || 1);
}

function trendsParams() {
  const params = new URLSearchParams({ kind: 'trends' });
  if (state.tab !== 'opportunity') params.set('tab', state.tab);
  if (state.tab !== 'video') {
    if (state.geo) params.set('geo', state.geo);
    if (state.topic === 'game') params.set('topic', 'game');
    if (state.days === 7) params.set('days', '7');
  }
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

function renderSidebar() {
  if (state.tab === 'video') {
    sidebarFilters.hidden = true;
    return;
  }
  sidebarFilters.hidden = false;
  const geos = state.data.geos;
  sidebarFilters.innerHTML = `
    <div class="steam-filter-group">
      <div class="field">
        <label for="trGeo">Quốc gia</label>
        <select id="trGeo">
          <option value="">Tất cả quốc gia</option>
          ${geos.map(g => `<option value="${esc(g.geo)}"${state.geo === g.geo ? ' selected' : ''}>${esc(geoName(g.geo))} (${g.n})</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="trTopic">Chủ đề</label>
        <select id="trTopic">
          <option value="all"${state.topic === 'all' ? ' selected' : ''}>Tất cả từ khóa</option>
          <option value="game"${state.topic === 'game' ? ' selected' : ''}>Chỉ Game</option>
        </select>
      </div>
      <div class="field">
        <label for="trDays">Khoảng ngày</label>
        <select id="trDays">
          <option value="1"${state.days === 1 ? ' selected' : ''}>Hôm nay</option>
          <option value="7"${state.days === 7 ? ' selected' : ''}>7 ngày</option>
        </select>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="trReset">Xóa bộ lọc</button>
      <p class="muted" style="font-size:var(--text-xs)">Facebook: không có nguồn công khai (CrowdTangle đã đóng). Weibo chỉ lấy được qua tophub (weibo.com chặn truy cập). Từ khóa khác ngôn ngữ chưa được ghép tự động.</p>
    </div>`;
}

export function initTrends(load) {
  reload = load;
  sidebarFilters.addEventListener('change', e => {
    if (e.target.id === 'trGeo') state.geo = e.target.value;
    else if (e.target.id === 'trTopic') state.topic = e.target.value;
    else if (e.target.id === 'trDays') state.days = Number(e.target.value) === 7 ? 7 : 1;
    else return;
    state.page = 1;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#trReset')) return;
    Object.assign(state, { geo: '', topic: 'all', days: 1, q: '', page: 1 });
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'trendsQuery') return;
    state.q = e.target.value;
    state.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reload, 300);
  });
  bar.addEventListener('click', async e => {
    const tab = e.target.closest('[data-trends-tab]');
    if (tab && !tab.disabled) {
      Object.assign(state, { tab: tab.dataset.trendsTab, page: 1 });
      reload();
      return;
    }
    const btn = e.target.closest('#trendsRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources: ['trends'] }) });
      toast('Đã cập nhật Trend Radar');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Trend Radar: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const play = e.target.closest('[data-yt-play]');
    if (play) {
      window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(play.dataset.ytPlay)}`, '_blank', 'noopener,noreferrer');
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
  dialog.addEventListener('close', () => {
    state.current = null;
    if (location.hash.startsWith('#trend=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', route);
  route();
}

export function resetTrends() {
  state.reqId++;
  sidebarFilters.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
  pager.innerHTML = '';
}

export async function loadTrends() {
  const reqId = ++state.reqId;
  const params = trendsParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const query = new URLSearchParams(params);
    query.delete('kind');
    if (state.tab === 'video') {
      query.set('tab', 'youtube');
      const [data, radar] = await Promise.all([api(`/api/trends?${query}`), api('/api/trends/radar?tab=cross')]);
      if (reqId !== state.reqId) return;
      state.data = { ...state.data, sources: radar.sources, counts: radar.counts, geos: radar.geos, formula: radar.formula };
      state.videos = data.counts?.youtube ?? 0;
      renderSidebar();
      renderBar(data.total, 'video');
      body.innerHTML = data.rows.length ? videoTableHtml(data.rows) : '<p class="signal-empty">Chưa có video. Bấm Làm mới để tải.</p>';
      pager.innerHTML = '';
      return;
    }
    const data = await api(`/api/trends/radar?${query}`);
    if (reqId !== state.reqId) return;
    state.data = data;
    renderSidebar();
    renderBar(data.total);
    body.innerHTML = data.rows.length ? radarTableHtml(data) : `<p class="signal-empty">${data.latest ? 'Không có từ khóa khớp bộ lọc.' : 'Chưa có dữ liệu. Bấm Làm mới để tải Trend Radar.'}</p>`;
    pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được Trend Radar: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderBar(total, kind = 'radar') {
  const hadFocus = bar.contains(document.activeElement);
  const { counts, sources } = state.data;
  const tab = (id, label, n, extra = '') => `<button type="button" class="chip" data-trends-tab="${esc(id)}" aria-pressed="${state.tab === id}"${extra}>${esc(label)}${n == null ? '' : `<span class="view-count">(${n.toLocaleString('en-US')})</span>`}</button>`;
  const chips = [
    tab('opportunity', 'Cơ hội', counts.opportunity ?? 0, ' title="Xếp theo điểm cơ hội: độ phủ × đà tăng ÷ (1 + nguồn cung)"'),
    tab('cross', 'Đa nền tảng', counts.cross ?? 0, ' title="Từ khóa xuất hiện ở từ 2 nền tảng trở lên"'),
    ...sources.map(s => (s.status === 'disabled'
      ? `<button type="button" class="chip" disabled data-empty="1" title="Chưa bật: thêm ${esc((s.needsKey ?? []).join(' / '))} vào .env (key miễn phí)">${esc(s.label)}<span class="view-count">(cần key)</span></button>`
      : tab(s.id, s.label, s.count, s.count ? '' : ' data-empty="1"'))),
    tab('video', 'Video YouTube Gaming', state.videos || null),
  ].join('');
  const head = kind === 'video' ? `${total.toLocaleString('en-US')} video YouTube Gaming` : `${total.toLocaleString('en-US')} từ khóa${state.tab === 'opportunity' ? ' (top 120 theo điểm)' : ''}`;
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="trendsRefresh">Làm mới</button>' : '';
  const note = kind === 'radar' && state.data.latest ? `<p class="muted" style="flex-basis:100%;font-size:var(--text-xs)">Dữ liệu ngày ${esc(state.data.latest)}. ${esc(state.data.formula)}${state.data.hasHistory ? '' : ' Chưa có lịch sử ngày trước nên đà tăng chưa tính (cần ≥ 2 ngày đồng bộ).'}</p>` : '';
  bar.innerHTML = `<h2 class="results-title">${head}</h2>
    <div class="chip-list signal-filters" role="group" aria-label="Chế độ xem Trend Radar">${chips}</div>
    ${refreshBtn}
    <input class="table-search" id="trendsQuery" type="search" placeholder="Tìm từ khóa..." aria-label="Tìm từ khóa" autocomplete="off" value="${esc(state.q)}">
    ${note}`;
  if (hadFocus) {
    const q = $('#trendsQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

const momentumCell = r => (r.isNew ? '<span class="badge badge-new" title="Chưa thấy trong 7 ngày trước">Mới</span>'
  : r.improve > 0 ? `<span title="Hạng tăng so với lần đồng bộ trước">↑ ${r.improve} hạng</span>` : NIL);
const supplyCell = r => (r.supply == null ? NIL : `<span title="Số game/app trong kho có tên chứa từ khóa">${r.supply.toLocaleString('en-US')}</span>`);
const exploreLink = r => `<a class="ext-pill" href="https://trends.google.com/trends/explore?q=${encodeURIComponent(r.term)}${state.geo ? `&geo=${encodeURIComponent(state.geo)}` : ''}" target="_blank" rel="noopener noreferrer">Google Trends${icon('external')}</a>`;
const termCell = r => `<td class="col-game"><div class="game"><div class="game-text"><div class="game-head">
  <a class="game-title" href="#trend=${encodeURIComponent(r.key)}" title="${esc(r.term)}">${esc(r.term)}</a>${r.is_game ? '<span class="badge badge-new">Game</span>' : ''}${copyName(r.term)}</div>
  <div class="game-sub">${r.geos.map(geoChip).join(' ')}</div></div></div></td>`;

function radarTableHtml(data) {
  const single = !['opportunity', 'cross'].includes(data.tab);
  const rows = data.rows;
  const start = (data.page - 1) * data.pageSize;
  if (single) {
    return `<table class="data-table signal-table trends-table">
      <thead><tr><th scope="col" class="num"><span>Hạng</span></th><th scope="col" class="col-game"><span>Từ khóa · ${esc(sourceName(data.tab))}</span></th><th scope="col"><span>Quốc gia</span></th>
      <th scope="col" class="num"><span>Chỉ số</span></th><th scope="col"><span>Đà tăng</span></th><th scope="col" class="num"><span>Game trong kho</span></th><th scope="col"><span>Mở</span></th></tr></thead>
      <tbody>${rows.map(r => { const s = r.sources[0]; return `<tr data-href="#trend=${encodeURIComponent(r.key)}">
        <td class="num">#${s.rank}</td>${termCell(r)}<td>${geoChip(s.geo)}</td><td class="num">${esc(s.label) || NIL}</td>
        <td>${momentumCell(r)}</td><td class="num">${supplyCell(r)}</td>
        <td class="trend-actions">${safeUrl(s.url) ? `<a class="ext-pill" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(sourceName(s.id))}${icon('external')}</a>` : ''}${exploreLink(r)}</td></tr>`; }).join('')}</tbody></table>`;
  }
  return `<table class="data-table signal-table trends-table">
    <thead><tr><th scope="col" class="num"><span>#</span></th><th scope="col" class="col-game"><span>Từ khóa</span></th><th scope="col"><span>Có trên nền tảng</span></th>
    <th scope="col"><span>Đà tăng</span></th><th scope="col" class="num"><span>Game trong kho</span></th>
    <th scope="col" class="num" title="${esc(data.formula)}"><span>Điểm cơ hội ⓘ</span></th><th scope="col"><span>Khám phá</span></th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr data-href="#trend=${encodeURIComponent(r.key)}">
      <td class="num">${start + i + 1}</td>${termCell(r)}
      <td class="steam-tags">${r.sources.map(s => `<span class="badge badge-neutral" title="${esc(sourceName(s.id))} · hạng #${s.rank} · ${esc(s.geo)}">${esc(sourceName(s.id))} #${s.rank}</span>`).join(' ')}</td>
      <td>${momentumCell(r)}</td><td class="num">${supplyCell(r)}</td>
      <td class="num" title="${r.coverage} nền tảng × đà ${r.momentum} ÷ (1 + ${r.supply ?? 0}) = ${r.opportunity}"><strong>${r.opportunity}</strong></td>
      <td class="trend-actions">${exploreLink(r)}</td></tr>`).join('')}</tbody></table>`;
}

function videoTableHtml(rows) {
  return `<table class="data-table signal-table yt-table">
    <thead><tr><th scope="col" class="col-game"><span>Video Gaming</span></th><th scope="col"><span>Kênh</span></th><th scope="col"><span>Danh mục</span></th>
    <th scope="col" class="num"><span>Lượt xem</span></th><th scope="col"><span>Thời gian</span></th><th scope="col"><span>Xem</span></th></tr></thead>
    <tbody>${rows.map(v => `<tr>
      <td class="col-game"><div class="game"><img class="yt-thumb" src="${esc(safeUrl(v.thumbnail))}" alt="" width="96" height="54" loading="lazy">
        <div class="game-text"><div class="game-head"><a class="game-title" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer" title="${esc(v.title)}">${esc(v.title)}</a>${copyName(v.title)}</div></div></div></td>
      <td>${esc(v.channel)}</td><td><span class="badge badge-neutral">${esc(v.category)}</span></td>
      <td class="num">${v.views_num ? compact(v.views_num) : esc(v.views_text)}</td><td class="muted">${esc(v.published_text)}</td>
      <td><a class="ext-pill" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer">YouTube${icon('external')}</a></td></tr>`).join('')}</tbody></table>`;
}

function route() {
  const m = location.hash.match(/^#trend=(.+)$/);
  if (m) open(decodeURIComponent(m[1]));
}

const searchLinks = term => {
  const q = encodeURIComponent(term);
  return [
    ['Google Trends', `https://trends.google.com/trends/explore?q=${q}${state.geo ? `&geo=${encodeURIComponent(state.geo)}` : ''}`],
    ['Google', `https://www.google.com/search?q=${q}`], ['YouTube', `https://www.youtube.com/results?search_query=${q}`],
    ['TikTok', `https://www.tiktok.com/search?q=${q}`], ['Douyin', `https://www.douyin.com/search/${q}`],
    ['X', `https://x.com/search?q=${q}`], ['Baidu', `https://www.baidu.com/s?wd=${q}`],
  ].map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${l}${icon('external')}</a>`).join('');
};

function seriesSection(d) {
  if (!d.series.length) return '<details class="panel section" open><summary>Lịch sử hạng</summary><p class="muted">Chưa có dữ liệu.</p></details>';
  return `<details class="panel section" open><summary>Hạng theo ngày trên từng nền tảng</summary><table class="mini-table">
    <thead><tr><th scope="col">Nền tảng</th><th scope="col">Quốc gia</th><th scope="col">Hạng theo ngày (cao hơn = tốt hơn)</th><th scope="col" class="num">Số ngày</th><th scope="col" class="num">Hạng mới nhất</th><th scope="col">Chỉ số</th><th scope="col">Trang nguồn</th></tr></thead>
    <tbody>${d.series.map(s => `<tr><td><span class="badge badge-neutral">${esc(sourceName(s.source))}</span></td><td>${geoChip(s.geo)}</td>
      <td class="sparkline" title="${esc(s.points.map(p => `${p.day}: #${p.rank}`).join(' · '))}">${s.points.length > 1 ? sparkline(s.points.map(p => ({ value: -p.rank }))) : '<span class="muted">1 ngày</span>'}</td>
      <td class="num">${s.points.length}</td><td class="num">#${s.points.at(-1).rank}</td><td>${esc(s.label) || NIL}</td>
      <td>${safeUrl(s.url) ? `<a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">Mở${icon('external')}</a>` : NIL}</td></tr>`).join('')}</tbody></table></details>`;
}

function gamesSection(d) {
  const href = g => (['gp', 'ios'].includes(g.store) ? `#app=${g.store}:${encodeURIComponent(g.id)}` : safeUrl(g.url));
  return `<details class="panel section" open><summary>Game/app trong kho trùng từ khóa (${d.supply ?? 0})</summary>${d.games.length
    ? `<table class="mini-table"><tbody>${d.games.map(g => `<tr><td><span class="badge badge-neutral">${esc(STORE_NAME[g.store] ?? g.store)}</span></td>
      <td>${href(g) ? `<a href="${esc(href(g))}"${href(g).startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${esc(g.title)}</a>` : esc(g.title)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Chưa có game nào trong kho mang tên này: khoảng trống thị trường tiềm năng.</p>'}</details>`;
}

async function open(key) {
  state.current = key;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = 'Chi tiết từ khóa';
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    if (!state.data.sources.length) state.data = { ...state.data, sources: (await api('/api/trends/radar?tab=cross')).sources }; // opened straight from a #trend= link
    const d = await api(`/api/trends/term?key=${encodeURIComponent(key)}${state.geo ? `&geo=${encodeURIComponent(state.geo)}` : ''}`);
    if (state.current !== key) return;
    drawerBody.innerHTML = `
      <div class="detail-head"><div class="detail-main">
        <div class="detail-title-row"><h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(d.term)}</h2>${copyName(d.term)}</div>
        <p class="detail-dev">${d.series.length} chuỗi hạng · ${new Set(d.series.map(s => s.source)).size} nền tảng</p>
        <div class="detail-links">${searchLinks(d.term)}</div></div></div>
      ${seriesSection(d)}
      ${gamesSection(d)}
      <details class="panel section" open><summary>Gợi ý tìm kiếm dài hơn (autocomplete)</summary><div id="trSuggest" class="chip-list"><span class="muted">Đang tải gợi ý…</span></div></details>`;
    $('#drawerTitle')?.focus();
    const s = await api(`/api/trends/suggest?q=${encodeURIComponent(d.term)}&geo=${encodeURIComponent(state.geo || d.series[0]?.geo || '')}`);
    if (state.current !== key) return;
    const chip = (t, from) => `<a class="chip chip-static" href="https://www.google.com/search?q=${encodeURIComponent(t)}" target="_blank" rel="noopener noreferrer" title="${from}">${esc(t)}</a>`;
    $('#trSuggest').innerHTML = s.note ? `<span class="muted">${esc(s.note)}</span>`
      : [...s.google.map(t => chip(t, 'Google')), ...s.youtube.filter(t => !s.google.includes(t)).map(t => chip(t, 'YouTube'))].join('') || '<span class="muted">Không có gợi ý.</span>';
  } catch (err) {
    if (state.current !== key) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được từ khóa</h2><p>${esc(err.message)}</p></div>`;
  }
}
