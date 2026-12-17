// Console section: PlayStation (PS5/PS4), Xbox (Series X|S / Game Pass), Nintendo Switch.
// Two views: the store listings (console_games) and "Top người chơi (ước lượng)", the reference games ranked by a third
// party's player estimate. Reference figures always show their source, kind and day: no console maker publishes them.
import { $, api, compact, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, relativeAge, safeUrl, toast } from './ui.js';
import { mediaSection, openMedia } from './drawer.js';
import { compareSection } from './generic-ui.js';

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
// Sub-platforms of the reference metrics (players_now_<sub>), shown with the store's name and logo.
const SUB_META = { ps: CONSOLE_META.ps, xbox: CONSOLE_META.xbox, switch: CONSOLE_META.nintendo };
// What gamedata.live builds a game's player range on (its row badge).
const BASIS = { Estimate: 'người xem Twitch × 15–60', Steam: 'người chơi Steam ÷ thị phần Steam giả định (10–30%)', Fortnite: 'số người chơi Fortnite công bố' };
const REF_NOTE = 'Sony, Microsoft và Nintendo không công bố số người chơi hay số bán của từng game (Nintendo chỉ công bố số bán các game bán chạy nhất của mình), nên số có nhãn Ước lượng hoặc Khoảng là ước tính của bên thứ ba, chỉ để tham khảo. gamedata.live suy ra người chơi từ người xem Twitch × 15–60 hoặc từ thị phần Steam; người xem Twitch chỉ là tín hiệu xu hướng. Hạng là thứ tự chính hãng công bố, không kèm số lượng.';

const state = {
  tab: 'store',   // 'store' | 'players'
  sub: 'ps',      // sub-platform of the players view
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
  state.tab = params.get('tab') === 'players' ? 'players' : 'store';
  state.sub = params.get('sub') in SUB_META ? params.get('sub') : 'ps';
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
  if (state.tab === 'players') {
    params.set('tab', 'players');
    params.set('sub', state.sub);
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.page > 1) params.set('page', String(state.page));
    return params;
  }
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
    const tab = e.target.closest('[data-console-tab]');
    const sub = e.target.closest('[data-console-sub]');
    if (tab || sub) {
      if (tab) state.tab = tab.dataset.consoleTab;
      else state.sub = sub.dataset.consoleSub;
      state.page = 1;
      body.innerHTML = '';
      reload();
      return;
    }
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
    query.delete('tab');
    if (state.tab === 'players') {
      const data = await api(`/api/console/players?${query}`);
      if (reqId !== state.reqId) return;
      sidebarFilters.hidden = true;
      renderBar(data);
      body.innerHTML = data.rows.length
        ? playersHtml(data)
        : '<p class="signal-empty">Chưa có ước lượng người chơi nào khớp. Bấm Làm mới để tải số liệu tham khảo (gamedata.live…).</p>';
      pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
      return;
    }
    // The estimates are an extra: the store list still shows when they cannot be read.
    const [data, est] = await Promise.all([api(`/api/console?${query}`), api('/api/console/estimates').catch(() => null)]);
    if (reqId !== state.reqId) return;
    state.genres = data.genres ?? [];
    state.counts = data.counts ?? {};
    renderSidebar();
    renderBar(data);
    body.innerHTML = data.rows.length
      ? tableHtml(data.rows, est)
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
  const players = state.tab === 'players';
  const tabs = `<div class="chip-list" role="group" aria-label="Chế độ xem Console">
      <button type="button" class="chip" data-console-tab="store" aria-pressed="${!players}">Bảng store</button>
      <button type="button" class="chip" data-console-tab="players" aria-pressed="${players}" title="Xếp theo ước lượng người chơi của bên thứ ba (gamedata.live), gồm cả game không có trong bảng store">Top người chơi (ước lượng)</button>
    </div>`;
  const chips = Object.entries(players ? SUB_META : CONSOLE_META).map(([k, m]) => {
    const n = counts?.[k] ?? 0;
    const on = (players ? state.sub : state.platform) === k;
    return `<button type="button" class="chip" data-console-${players ? 'sub' : 'plat'}="${k}" aria-pressed="${on}"><img src="${m.logo}" alt="" width="14" height="14">${esc(m.name)}<span class="view-count">(${n})</span></button>`;
  }).join('');
  const refreshBtn = isAdmin ? '<button type="button" class="btn btn-secondary" id="consoleRefresh">Làm mới</button>' : '';
  bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game ${players ? `có ước lượng người chơi trên ${esc(SUB_META[state.sub].name)}` : 'Console'}</h2>
    ${tabs}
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

// A player range from a third party: '~75K–300K' with its source and day in the tooltip, the source named under it.
// e: { lo, hi, source, day }; sources: { id: label }.
function estimateCell(e, sources) {
  if (!e || e.hi == null) return `<td class="num">${NIL}</td>`;
  const src = sources?.[e.source] ?? e.source;
  return `<td class="num" title="Nguồn: ${esc(src)} · ${esc(e.day)} · ước lượng của bên thứ ba, chỉ để tham khảo"><i class="metric-estimate">~${e.lo == null ? '' : `${compact(e.lo)}–`}${compact(e.hi)}</i><small class="metric-src">${esc(src)}</small></td>`;
}

function tableHtml(rows, est) {
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      <th scope="col"><span>Hệ máy</span></th>
      ${sortTh('rank', 'Hạng', 'num')}
      ${sortTh('title', 'Game', 'col-game')}
      <th scope="col"><span>Thể loại</span></th>
      ${sortTh('released', 'Phát hành')}
      ${sortTh('price', 'Giá', 'num')}
      ${sortTh('score', 'Đánh giá', 'num')}
      <th scope="col" class="num" title="Ước lượng số người đang chơi của bên thứ ba; hãng console không công bố số này"><span>Người chơi (ước lượng)</span></th>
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
        ${estimateCell(est?.rows?.[`${g.platform}:${g.id}`], est?.sources)}
        <td>${safeUrl(g.store_url) ? `<a class="ext-pill" href="${esc(safeUrl(g.store_url))}" target="_blank" rel="noopener noreferrer">Store${icon('external')}</a>` : NIL}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`;
}

// Reference games ranked by estimated players on state.sub. A row opens its store listing when one has the same title,
// otherwise the reference-only panel (#console=ref:<title key>).
function playersHtml({ rows, page, pageSize, sources }) {
  const sub = state.sub, name = SUB_META[sub].name;
  const subs = g => Object.keys(g.extra?.platforms ?? {}).map(s => SUB_META[s]?.name).filter(Boolean).join(' · ');
  return `<table class="data-table signal-table steam-table">
    <thead><tr>
      <th scope="col" class="num"><span>#</span></th>
      <th scope="col" class="col-game"><span>Game</span></th>
      <th scope="col" class="num" title="Khoảng ước lượng số người đang chơi của bên thứ ba; hãng console không công bố số này"><span>Đang chơi trên ${esc(name)} (ước lượng)</span></th>
      <th scope="col" class="num"><span>7 ngày</span></th>
      <th scope="col" class="num" title="Số người đang chơi trên Steam do Steam công bố, để đối chiếu"><span>Steam (chính xác)</span></th>
      <th scope="col"><span>Cách ước lượng</span></th>
      <th scope="col"><span>Nguồn</span></th>
    </tr></thead>
    <tbody>${rows.map((g, i) => {
      const m = g.metrics, hi = m[`players_now_${sub}_max`], chg = m.change_7d_pct?.value;
      const href = `#console=${g.store ?? `ref:${encodeURIComponent(g.id)}`}`;
      const link = safeUrl(g.extra?.links?.[hi.source]);
      return `<tr data-href="${esc(href)}">
        <td class="num">${(page - 1) * pageSize + i + 1}</td>
        <td class="col-game"><div class="game">
          ${safeUrl(g.icon) ? `<img class="game-icon" src="${esc(safeUrl(g.icon))}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">` : '<span class="game-icon"></span>'}
          <div class="game-text">
            <div class="game-head"><a class="game-title" href="${esc(href)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
            <div class="game-sub"><span class="dev">${esc([g.developer, subs(g)].filter(Boolean).join(' · '))}</span></div>
          </div>
        </div></td>
        ${estimateCell({ lo: m[`players_now_${sub}_min`]?.value, hi: hi.value, source: hi.source, day: hi.day }, sources)}
        <td class="num">${chg == null ? NIL : `<span class="${chg < 0 ? 'delta-down' : 'delta-up'}">${chg < 0 ? '▼' : '▲'} ${Math.abs(chg)}%</span>`}</td>
        <td class="num">${m.steam_ccu ? compact(m.steam_ccu.value) : NIL}</td>
        <td>${BASIS[g.extra?.basis?.[hi.source]] ? esc(BASIS[g.extra.basis[hi.source]]) : NIL}</td>
        <td>${link ? `<a class="ext-pill" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(sources?.[hi.source] ?? hi.source)}${icon('external')}</a>` : esc(sources?.[hi.source] ?? hi.source)}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>
  <p class="hint panel-note">${REF_NOTE}</p>`;
}

// 'Số liệu tham khảo': every metric of every reference source for one game (GET /api/console/ref), '' when there is none.
function refSection(ref) {
  if (!ref?.history?.length) return '';
  const sourceLabel = s => ref.sources?.[s] ?? s;
  const basis = BASIS[ref.extra?.basis?.gamedata];
  const asof = Object.entries(ref.extra?.asof ?? {}).filter(([, v]) => v).map(([s, v]) => `${esc(sourceLabel(s))}: số liệu kỳ ${esc(v)}`);
  return compareSection(ref, {
    label: m => ref.labels?.[m] ?? m, sourceLabel, title: 'Số liệu tham khảo',
    order: m => (m.startsWith('players_now') ? 0 : m.startsWith('rank_') ? 2 : 1),
    note: [REF_NOTE, basis ? `Game này: gamedata.live tính từ ${basis}.` : '', ...asof].filter(Boolean).join(' '),
  });
}

function route() {
  const m = location.hash.match(/^#console=(ps|xbox|nintendo|ref):(.+)$/);
  if (!m) return;
  open(m[1], decodeURIComponent(m[2]));
}

// A reference game with no store listing: title, platforms and the reference section only.
async function refHtml(id) {
  const g = await api(`/api/console/ref?id=${encodeURIComponent(id)}`);
  if (!g.id) throw new Error('Chưa có số liệu tham khảo cho game này');
  state.currentApp = null;
  return `
    <div class="detail-head"><div class="detail-main">
      <div class="detail-title-row">
        ${safeUrl(g.icon) ? `<img class="game-icon" src="${esc(safeUrl(g.icon))}" alt="" width="36" height="36" referrerpolicy="no-referrer">` : ''}
        <h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(g.title)}</h2>${copyName(g.title)}
      </div>
      <p class="detail-dev">${[g.developer, g.genre, g.released].filter(Boolean).map(esc).join(' · ')}</p>
      <div class="detail-badges">${Object.keys(g.extra?.platforms ?? {}).map(s => `<span class="badge badge-ios">${esc(SUB_META[s]?.name ?? s)}</span>`).join('')}</div>
      <p class="hint">Game này chưa có trong bảng store đã đồng bộ; dưới đây chỉ là số liệu tham khảo từ các nguồn bên ngoài.</p>
    </div></div>
    ${refSection(g)}`;
}

async function open(platform, id) {
  const key = `${platform}:${id}`;
  state.current = key;
  dialog.classList.remove('is-wide');
  if (!dialog.open) dialog.showModal();
  const m = CONSOLE_META[platform] ?? { name: 'Console', logo: '/img/console.svg' };
  $('#drawerLabel').textContent = `Chi tiết game ${m.name}`;
  $('#drawerBack').hidden = true;
  drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
  drawerBody.scrollTop = 0;
  try {
    if (platform === 'ref') {
      const html = await refHtml(id);
      if (state.current !== key) return;
      drawerBody.innerHTML = html;
      $('#drawerTitle')?.focus();
      return;
    }
    const g = await api(`/api/console/${platform}/${encodeURIComponent(id)}`);
    // Reference figures are matched by title; the store detail still shows when they cannot be read.
    const ref = await api(`/api/console/ref?title=${encodeURIComponent(g.title)}`).catch(() => null);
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
      ${refSection(ref)}
      <div id="consoleMedia">${mediaSection(state.currentApp)}</div>
      ${g.description ? `<details class="panel section" open><summary>Mô tả</summary><p class="desc">${esc(g.description)}</p></details>` : ''}`;
    $('#drawerTitle')?.focus();
  } catch (err) {
    if (state.current !== key) return;
    drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được game Console</h2><p>${esc(err.message)}</p></div>`;
  }
}

