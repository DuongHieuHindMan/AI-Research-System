// GG & YouTube (Trend & Video) section:
// - Tab 1: YouTube Gaming Trending, Mobile Game Trailers, Official Channel RSS (playable inline in Lightbox!)
// - Tab 2: Google Trends Daily Searches (VN, US, JP, KR, GB) + Google Gaming Search Suggest.
import { $, api, compact, copyName, COUNTRY_NAMES, esc, flagUrl, icon, isAdmin, NIL, safeUrl, toast } from './ui.js';

const view = $('#trendsView');
const tabs = $('#trendsTabs');
const bar = $('#trendsBar');
const body = $('#trendsBody');
const sidebarFilters = $('#trendsFilters');

const state = {
  tab: 'youtube', // 'youtube' | 'google'
  q: '',
  geo: '',
  category: '',
  gaming: false,
  sort: 'views',
  dir: 'desc',
  reqId: 0,
  geos: [],
  categories: [],
  counts: {},
};

let reload = () => {};

export function readTrendsParams(params) {
  state.tab = params.get('tab') === 'google' ? 'google' : 'youtube';
  state.q = params.get('q') ?? '';
  state.geo = (params.get('geo') ?? '').toUpperCase();
  state.category = params.get('category') ?? '';
  state.gaming = params.get('gaming') === '1';
  state.sort = params.get('sort') ?? (state.tab === 'youtube' ? 'views' : 'traffic');
  state.dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
}

function trendsParams() {
  const params = new URLSearchParams({ kind: 'trends' });
  if (state.tab !== 'youtube') params.set('tab', state.tab);
  if (state.geo && state.tab === 'google') params.set('geo', state.geo);
  if (state.category && state.tab === 'youtube') params.set('category', state.category);
  if (state.gaming && state.tab === 'google') params.set('gaming', '1');
  if (state.q.trim()) params.set('q', state.q.trim());
  params.set('sort', state.sort);
  params.set('dir', state.dir);
  return params;
}

function openYoutubeLightbox(videoId, title) {
  const lb = $('#lightbox');
  const img = $('#lightboxImg');
  const iframe = $('#lightboxVideo');
  const clip = $('#lightboxClip');
  const prev = $('#lightboxPrev');
  const next = $('#lightboxNext');
  const count = $('#lightboxCount');
  if (!lb || !iframe) return window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, '_blank', 'noopener,noreferrer');
  img.hidden = true;
  clip.hidden = true;
  clip.pause();
  prev.hidden = true;
  next.hidden = true;
  iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`;
  iframe.hidden = false;
  count.textContent = title || 'YouTube Video';
  if (!lb.open) lb.showModal();
}

function renderSidebar() {
  sidebarFilters.hidden = false;
  if (state.tab === 'youtube') {
    sidebarFilters.innerHTML = `
      <div class="steam-filter-group">
        <div class="field">
          <label for="ytCategory">Danh mục YouTube</label>
          <select id="ytCategory">
            <option value="">Tất cả danh mục</option>
            ${state.categories.map(c => `<option value="${esc(c)}"${state.category === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ytSort">Sắp xếp theo</label>
          <select id="ytSort">
            <option value="views"${state.sort === 'views' ? ' selected' : ''}>Lượt xem cao nhất</option>
            <option value="title"${state.sort === 'title' ? ' selected' : ''}>Tên video (A–Z)</option>
          </select>
        </div>
        <button type="button" class="btn btn-secondary btn-block" id="trendsReset">Xóa bộ lọc</button>
      </div>`;
  } else {
    sidebarFilters.innerHTML = `
      <div class="steam-filter-group">
        <div class="field">
          <label for="ggGeo">Quốc gia Google Trends</label>
          <select id="ggGeo">
            <option value="">Tất cả quốc gia</option>
            ${state.geos.map(g => `<option value="${esc(g)}"${state.geo === g ? ' selected' : ''}>${esc(g)} · ${esc(COUNTRY_NAMES[g.toLowerCase()] ?? g)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="check"><input type="checkbox" id="ggGamingOnly"${state.gaming ? ' checked' : ''}>Chỉ từ khóa Game &amp; Gaming</label>
        </div>
        <button type="button" class="btn btn-secondary btn-block" id="trendsReset">Xóa bộ lọc</button>
      </div>`;
  }
}

export function initTrends(load) {
  reload = load;
  tabs.addEventListener('click', e => {
    const tab = e.target.closest('[data-trends-tab]');
    if (!tab || tab.dataset.trendsTab === state.tab) return;
    state.tab = tab.dataset.trendsTab;
    state.sort = state.tab === 'youtube' ? 'views' : 'traffic';
    state.dir = 'desc';
    reload();
  });
  sidebarFilters.addEventListener('change', e => {
    if (e.target.id === 'ytCategory') state.category = e.target.value;
    else if (e.target.id === 'ytSort') {
      state.sort = e.target.value;
      state.dir = state.sort === 'title' ? 'asc' : 'desc';
    } else if (e.target.id === 'ggGeo') state.geo = e.target.value;
    else if (e.target.id === 'ggGamingOnly') state.gaming = e.target.checked;
    else return;
    reload();
  });
  sidebarFilters.addEventListener('click', e => {
    if (!e.target.closest('#trendsReset')) return;
    state.geo = '';
    state.category = '';
    state.gaming = false;
    state.q = '';
    reload();
  });
  bar.addEventListener('input', e => {
    if (e.target.id !== 'trendsQuery') return;
    state.q = e.target.value;
    reload();
  });
  bar.addEventListener('click', async e => {
    const geoChip = e.target.closest('[data-gg-geo]');
    if (geoChip) {
      state.geo = state.geo === geoChip.dataset.ggGeo ? '' : geoChip.dataset.ggGeo;
      reload();
      return;
    }
    const btn = e.target.closest('#trendsRefresh');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    try {
      await api('/api/sync/free', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sources: ['trends'] }),
      });
      toast('Đã cập nhật Google Trends & YouTube Gaming');
      reload();
    } catch (err) {
      toast(`Lỗi đồng bộ Trend & Video: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Làm mới';
    }
  });
  body.addEventListener('click', e => {
    const play = e.target.closest('[data-yt-play]');
    if (play) {
      openYoutubeLightbox(play.dataset.ytPlay, play.dataset.ytTitle);
      return;
    }
    if (e.target.closest('a, button')) return;
    const row = e.target.closest('tr[data-yt-id]');
    if (row) openYoutubeLightbox(row.dataset.ytId, row.dataset.ytTitle);
  });
}

export function resetTrends() {
  state.reqId++;
  sidebarFilters.hidden = true;
  body.innerHTML = '';
  bar.innerHTML = '';
}

export async function loadTrends() {
  const reqId = ++state.reqId;
  const params = trendsParams();
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  view.setAttribute('aria-busy', 'true');
  renderTabs();
  if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  try {
    const query = new URLSearchParams(params);
    query.delete('kind');
    const data = await api(`/api/trends?${query}`);
    if (reqId !== state.reqId) return;
    state.geos = data.geos ?? [];
    state.categories = data.categories ?? [];
    state.counts = data.counts ?? {};
    renderTabs();
    renderSidebar();
    renderBar(data);
    if (!data.rows.length) {
      body.innerHTML = '<p class="signal-empty">Chưa có dữ liệu khớp bộ lọc. Bấm Làm mới để tải Google Trends &amp; YouTube Gaming.</p>';
    } else {
      body.innerHTML = state.tab === 'youtube' ? youtubeTableHtml(data.rows) : googleTableHtml(data.rows);
    }
  } catch (err) {
    if (reqId !== state.reqId) return;
    body.innerHTML = `<p class="signal-empty">Không tải được dữ liệu Trend &amp; Video: ${esc(err.message)}</p>`;
  } finally {
    if (reqId === state.reqId) view.removeAttribute('aria-busy');
  }
}

function renderTabs() {
  const ytTab = tabs.querySelector('[data-trends-tab="youtube"]');
  const ggTab = tabs.querySelector('[data-trends-tab="google"]');
  ytTab.setAttribute('aria-pressed', String(state.tab === 'youtube'));
  ggTab.setAttribute('aria-pressed', String(state.tab === 'google'));
  ytTab.innerHTML = `<img src="/img/youtube.svg" alt="" width="15" height="15">YouTube Gaming Video <span class="view-count">(${state.counts.youtube ?? 0})</span>`;
  ggTab.innerHTML = `<img src="/img/google.svg" alt="" width="15" height="15">Google Trends <span class="view-count">(${state.counts.google ?? 0})</span>`;
}

function renderBar({ total }) {
  const hadFocus = bar.contains(document.activeElement);
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="trendsRefresh">Làm mới</button>' : '';
  const geoChips = state.tab === 'google'
    ? `<div class="chip-list signal-filters">${state.geos.map(g => `<button type="button" class="chip" data-gg-geo="${esc(g)}" aria-pressed="${state.geo === g}"><img class="steam-flag" src="${esc(flagUrl(g))}" alt="" width="16" height="12">${esc(g)}</button>`).join('')}</div>`
    : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} ${state.tab === 'youtube' ? 'video YouTube Gaming' : 'từ khóa Google Trends'}</h2>
    ${geoChips}
    ${refreshBtn}
    <input class="table-search" id="trendsQuery" type="search" placeholder="${state.tab === 'youtube' ? 'Tìm video, tên game, kênh YouTube...' : 'Tìm từ khóa xu hướng, tin tức...'}" aria-label="Tìm kiếm" autocomplete="off" value="${esc(state.q)}">`;
  if (hadFocus) {
    const q = $('#trendsQuery');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

function youtubeTableHtml(rows) {
  return `<table class="data-table signal-table yt-table">
    <thead><tr>
      <th scope="col" class="col-game"><span>Video Gaming</span></th>
      <th scope="col"><span>Kênh</span></th>
      <th scope="col"><span>Danh mục</span></th>
      <th scope="col" class="num"><span>Lượt xem</span></th>
      <th scope="col"><span>Thời gian</span></th>
      <th scope="col"><span>Xem</span></th>
    </tr></thead>
    <tbody>${rows.map(v => `<tr data-yt-id="${esc(v.id)}" data-yt-title="${esc(v.title)}">
      <td class="col-game"><div class="game">
        <button type="button" class="yt-thumb-btn" data-yt-play="${esc(v.id)}" data-yt-title="${esc(v.title)}" aria-label="Phát video ${esc(v.title)}">
          <img class="yt-thumb" src="${esc(safeUrl(v.thumbnail))}" alt="" width="96" height="54" loading="lazy">
          <span class="yt-play-dot">${icon('play')}</span>
          ${v.duration ? `<span class="yt-dur">${esc(v.duration)}</span>` : ''}
        </button>
        <div class="game-text">
          <div class="game-head"><button type="button" class="yt-title-btn" data-yt-play="${esc(v.id)}" data-yt-title="${esc(v.title)}" title="${esc(v.title)}">${esc(v.title)}</button>${copyName(v.title)}</div>
        </div>
      </div></td>
      <td>${esc(v.channel)}</td>
      <td><span class="badge badge-neutral">${esc(v.category)}</span></td>
      <td class="num" data-field="downloads">${v.views_num ? compact(v.views_num) : esc(v.views_text)}</td>
      <td class="muted">${esc(v.published_text)}</td>
      <td><a class="ext-pill" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer">YouTube${icon('external')}</a></td>
    </tr>`).join('')}</tbody>
  </table>`;
}

function googleTableHtml(rows) {
  return `<table class="data-table signal-table trends-table">
    <thead><tr>
      <th scope="col"><span>Quốc gia</span></th>
      <th scope="col" class="num"><span>Hạng</span></th>
      <th scope="col" class="col-game"><span>Từ khóa xu hướng</span></th>
      <th scope="col" class="num"><span>Lượt tìm</span></th>
      <th scope="col"><span>Tin tức / Gợi ý</span></th>
      <th scope="col"><span>Khám phá</span></th>
    </tr></thead>
    <tbody>${rows.map(r => `<tr${r.is_gaming ? ' class="is-fresh"' : ''}>
      <td><span class="steam-country"><img class="steam-flag" src="${esc(flagUrl(r.geo))}" alt="" width="16" height="12">${esc(r.geo)}</span></td>
      <td class="num">#${r.rank}</td>
      <td class="col-game"><div class="game">
        ${r.picture ? `<img class="game-icon" src="${esc(safeUrl(r.picture))}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <div class="game-text">
          <div class="game-head">
            <a class="game-title" href="https://trends.google.com/trends/explore?q=${encodeURIComponent(r.keyword)}&geo=${encodeURIComponent(r.geo)}" target="_blank" rel="noopener noreferrer" title="${esc(r.keyword)}">${esc(r.keyword)}</a>
            ${r.is_gaming ? '<span class="badge badge-new">Gaming</span>' : ''}
            ${copyName(r.keyword)}
          </div>
          <div class="game-sub"><span class="dev">${esc(r.news_source || (r.source === 'google_suggest' ? 'Google Suggest' : 'Google Trends'))}</span></div>
        </div>
      </div></td>
      <td class="num" data-field="revenue">${esc(r.traffic)}</td>
      <td class="trend-news">${r.news_title ? (safeUrl(r.news_url) ? `<a href="${esc(safeUrl(r.news_url))}" target="_blank" rel="noopener noreferrer">${esc(r.news_title)}</a>` : esc(r.news_title)) : NIL}</td>
      <td class="trend-actions">
        <a class="ext-pill" href="https://www.youtube.com/results?search_query=${encodeURIComponent(r.keyword)}" target="_blank" rel="noopener noreferrer">YT${icon('external')}</a>
        <a class="ext-pill" href="https://www.google.com/search?q=${encodeURIComponent(r.keyword)}" target="_blank" rel="noopener noreferrer">GG${icon('external')}</a>
      </td>
    </tr>`).join('')}</tbody>
  </table>`;
}

