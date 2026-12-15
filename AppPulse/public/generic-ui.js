// Default section UI for a platform whose manifest has ui = null: a sortable table of its manifest columns, search,
// paging, and a detail panel (latest metrics + a small history per metric). Data: GET /api/<api>, GET /api/<api>/:id.
import { $, api, compact, copyName, dateCell, esc, icon, isAdmin, NIL, onPageChange, pagerHtml, safeUrl, toast } from './ui.js';

// kind 'estimate' is marked with "~" (italic), 'rank' reads #n, anything else is a plain compact figure.
export function formatMetric(m) {
  if (!m || m.value == null) return NIL;
  if (m.kind === 'rank') return `#${esc(m.value)}`;
  const text = compact(m.value);
  return m.kind === 'estimate' ? `<i class="metric-estimate" title="Ước tính">~${text}</i>` : text;
}

// Inline SVG line through one metric's history, oldest first.
function sparkline(points) {
  if (points.length < 2) return '';
  const values = points.map(p => p.value);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const xy = points.map((p, i) => `${((i / (points.length - 1)) * 100).toFixed(1)},${(hi === lo ? 10 : 20 - ((p.value - lo) / (hi - lo)) * 20).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 100 20" width="120" height="24" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}

// No icon (Roblox search rows have none): an empty tile, not a broken image.
const iconHtml = g => (safeUrl(g.icon) ? `<img class="game-icon" src="${esc(safeUrl(g.icon))}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">` : '<span class="game-icon"></span>');

export function createGenericUi(p) {
  const view = $(`#${p.id}View`);
  const dialog = $('#drawer');
  const drawerBody = $('#drawerBody');
  const columns = p.columns ?? [];
  const defaultSort = columns[0]?.metric ?? '';
  const defaultDir = metric => (/rank/.test(metric) ? 'asc' : 'desc');
  const state = { q: '', sort: defaultSort, dir: defaultDir(defaultSort), page: 1, reqId: 0, current: null };
  let reload = () => {};
  let bar;
  let body;
  let pager;

  const params = () => {
    const out = new URLSearchParams({ kind: p.id });
    if (state.q.trim()) out.set('q', state.q.trim());
    if (state.sort !== defaultSort || state.dir !== defaultDir(defaultSort)) {
      out.set('sort', state.sort);
      out.set('dir', state.dir);
    }
    if (state.page > 1) out.set('page', String(state.page));
    return out;
  };

  const read = q => {
    state.q = q.get('q') ?? '';
    state.sort = columns.some(c => c.metric === q.get('sort')) ? q.get('sort') : defaultSort;
    state.dir = q.get('dir') === 'asc' || q.get('dir') === 'desc' ? q.get('dir') : defaultDir(state.sort);
    state.page = Math.max(1, Number(q.get('page')) || 1);
  };

  const reset = () => {
    state.reqId++;
    body.innerHTML = bar.innerHTML = pager.innerHTML = '';
  };

  const sortTh = c => {
    const active = state.sort === c.metric;
    const aria = active ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    return `<th scope="col" class="num"${aria}><button type="button" class="sort-btn" data-sort="${esc(c.metric)}">${esc(c.label)}${icon(active ? (state.dir === 'asc' ? 'up' : 'down') : 'sort')}</button></th>`;
  };

  const tableHtml = rows => `<table class="data-table signal-table steam-table">
    <thead><tr><th scope="col"><span>Game</span></th><th scope="col"><span>Thể loại</span></th>${columns.map(sortTh).join('')}</tr></thead>
    <tbody>${rows.map(g => `<tr data-href="#${p.id}=${encodeURIComponent(g.id)}">
      <td><div class="game">
        ${iconHtml(g)}
        <div class="game-text">
          <div class="game-head"><a class="game-title" href="#${p.id}=${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>${copyName(g.title)}</div>
          <div class="game-sub"><span class="dev">${esc(g.developer)}</span></div>
        </div>
      </div></td>
      <td>${g.genre ? esc(g.genre) : NIL}</td>
      ${columns.map(c => `<td class="num">${formatMetric(g.metrics?.[c.metric])}</td>`).join('')}
    </tr>`).join('')}</tbody></table>`;

  function renderBar(total) {
    const hadFocus = bar.contains(document.activeElement);
    bar.innerHTML = `<h2 class="results-title">${total.toLocaleString('en-US')} game ${esc(p.label)}</h2>
      ${isAdmin ? '<button type="button" class="btn btn-secondary" data-refresh>Làm mới</button>' : ''}
      <input class="table-search" type="search" data-q placeholder="Tìm game ${esc(p.label)}..." aria-label="Tìm game ${esc(p.label)}" autocomplete="off" value="${esc(state.q)}">`;
    if (hadFocus) {
      const q = bar.querySelector('[data-q]');
      q.focus();
      q.setSelectionRange(q.value.length, q.value.length);
    }
  }

  async function load() {
    const reqId = ++state.reqId;
    const q = params();
    history.replaceState(null, '', `${location.pathname}?${q}${location.hash}`);
    view.setAttribute('aria-busy', 'true');
    if (!body.innerHTML) body.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
    try {
      q.delete('kind');
      q.set('page_size', 50);
      const data = await api(`/api/${p.api}?${q}`);
      if (reqId !== state.reqId) return;
      renderBar(data.total);
      body.innerHTML = data.rows.length ? tableHtml(data.rows) : `<p class="signal-empty">Chưa có game ${esc(p.label)} nào khớp. Bấm Làm mới để đồng bộ.</p>`;
      pager.innerHTML = data.rows.length ? pagerHtml({ total: data.total, page: data.page, pageSize: data.pageSize, count: data.rows.length }) : '';
    } catch (err) {
      if (reqId !== state.reqId) return;
      body.innerHTML = `<p class="signal-empty">Không tải được dữ liệu ${esc(p.label)}: ${esc(err.message)}</p>`;
    } finally {
      if (reqId === state.reqId) view.removeAttribute('aria-busy');
    }
  }

  function historyHtml(history) {
    const byMetric = Map.groupBy(history ?? [], h => h.metric);
    const label = m => columns.find(c => c.metric === m)?.label ?? m;
    return [...byMetric].map(([metric, list]) => {
      const points = list.toSorted((a, b) => (a.day < b.day ? -1 : 1));
      const last = points.at(-1);
      return `<tr><td>${esc(label(metric))}</td><td class="sparkline">${sparkline(points)}</td><td class="num">${points.length} ngày</td><td class="num">${formatMetric(last)}</td><td>${esc(last.day)}</td></tr>`;
    }).join('');
  }

  async function open(id) {
    state.current = id;
    dialog.classList.remove('is-wide');
    if (!dialog.open) dialog.showModal();
    $('#drawerLabel').textContent = `Chi tiết game ${p.label}`;
    $('#drawerBack').hidden = true;
    drawerBody.innerHTML = '<div class="detail-skeleton"><span class="skeleton" style="width:45%"></span><span class="skeleton" style="width:80%"></span></div>';
    try {
      const g = await api(`/api/${p.api}/${encodeURIComponent(id)}`);
      if (state.current !== id) return;
      const latest = Object.entries(g.metrics ?? {});
      const label = m => columns.find(c => c.metric === m)?.label ?? m;
      const hist = historyHtml(g.history);
      drawerBody.innerHTML = `
        <div class="detail-head"><div class="detail-main">
          <div class="detail-title-row">
            ${iconHtml(g)}
            <h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(g.title)}</h2>${copyName(g.title)}
          </div>
          <p class="detail-dev">${[g.developer, g.genre, g.released].filter(Boolean).map(esc).join(' · ')}</p>
          <div class="detail-links">${safeUrl(g.url) ? `<a href="${esc(safeUrl(g.url))}" target="_blank" rel="noopener noreferrer">Mở trên ${esc(p.label)}${icon('external')}</a>` : ''}</div>
        </div></div>
        <div class="kpis">${latest.map(([m, v]) => `<div class="kpi"><div class="kpi-label">${esc(label(m))}</div><div class="kpi-value">${formatMetric(v)}</div><div class="kpi-note">${esc(v.source ?? '')} · ${esc(v.day ?? '')}</div></div>`).join('') || '<p class="hint">Chưa có số liệu.</p>'}</div>
        ${hist ? `<details class="panel section" open><summary>Lịch sử</summary><table class="mini-table"><tbody>${hist}</tbody></table></details>` : ''}`;
      $('#drawerTitle')?.focus();
    } catch (err) {
      if (state.current !== id) return;
      drawerBody.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được game ${esc(p.label)}</h2><p>${esc(err.message)}</p></div>`;
    }
  }

  const route = () => {
    const m = location.hash.match(new RegExp(`^#${p.id}=(.+)$`));
    if (m) open(decodeURIComponent(m[1]));
  };

  const start = fn => {
    reload = () => fn();
    view.innerHTML = '<div class="signal-bar" data-bar></div><div class="signal-table-wrap" data-body></div><div class="pager" data-pager></div>';
    [bar, body, pager] = ['data-bar', 'data-body', 'data-pager'].map(a => view.querySelector(`[${a}]`));
    bar.addEventListener('input', e => {
      if (!e.target.matches('[data-q]')) return;
      state.q = e.target.value;
      state.page = 1;
      reload();
    });
    bar.addEventListener('click', async e => {
      const btn = e.target.closest('[data-refresh]');
      if (!btn) return;
      btn.disabled = true;
      btn.textContent = 'Đang đồng bộ…';
      try {
        await api('/api/sync/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources: [p.id] }) });
        toast(`Đã cập nhật dữ liệu ${p.label}`);
        reload();
      } catch (err) {
        toast(`Lỗi đồng bộ ${p.label}: ${err.message}`);
        btn.disabled = false;
        btn.textContent = 'Làm mới';
      }
    });
    body.addEventListener('click', e => {
      const sortBtn = e.target.closest('[data-sort]');
      if (sortBtn) {
        const k = sortBtn.dataset.sort;
        if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        else [state.sort, state.dir] = [k, defaultDir(k)];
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
    dialog.addEventListener('close', () => {
      state.current = null;
      if (location.hash.startsWith(`#${p.id}=`)) history.replaceState(null, '', location.pathname + location.search);
    });
    window.addEventListener('hashchange', route);
    route();
    return { read, reset, load };
  };

  return { start };
}
