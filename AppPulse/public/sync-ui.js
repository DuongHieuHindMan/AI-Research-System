// Sync dialog: starts a background sync on the server and polls its progress, and in its second tab lists the runs
// logged so far. The ticked countries are synced one after another in a single run.
import { $, api, countryLabel, esc, isOwner, STORE_NAME, toast } from './ui.js';
import { platformList } from './sections.js';

// The data facts start hidden in the HTML, so the public domain never flashes them
// before this runs.
$('#syncBox').hidden = !isOwner;
const dialog = $('#syncDialog');
const form = $('#syncForm');
const POLL_MS = 1500;
const DEFAULT_COUNTRY = 'us';
// Other countries offered in the list. Google Play has no store in China, so cn is iOS only.
const PRESETS = ['gb', 'jp', 'kr', 'cn', 'de', 'fr', 'ca', 'au', 'br', 'in', 'id', 'vn', 'th', 'mx', 'tr', 'ph', 'tw', 'ru', 'es', 'it'];
let pollTimer;
let running = false;
let getMeta = () => null;
let onFinished = async () => {};

export function openSyncDialog() {
  showTab('sync');
  renderCountries();
  loadKinds();
  if (!dialog.open) dialog.showModal();
}

// Đồng bộ or Lịch sử; the history is read again each time its tab opens.
function showTab(name) {
  for (const tab of dialog.querySelectorAll('[data-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
  for (const panel of dialog.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
  if (name === 'history') loadSyncLog();
}

// Games and apps each on or off, for the syncs started here and the scheduled ones alike: saved as soon as changed.
const kindBoxes = () => [...form.querySelectorAll('input[name="kinds"]')];
// What the scheduled task runs: AppstoreSpy, orb or neither, so ticking one clears the other.
const autoBoxes = () => [...form.querySelectorAll('input[name="auto"]')];

async function loadKinds() {
  try {
    const kinds = await api('/api/settings/sync');
    for (const box of kindBoxes()) box.checked = !!kinds[box.value];
    for (const box of autoBoxes()) box.checked = kinds.auto === box.value;
  } catch {
    // The boxes keep what they showed.
  }
}

async function saveKinds(e) {
  try {
    await api('/api/settings/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(kindBoxes().map(box => [box.value, box.checked]))),
    });
  } catch (err) {
    e.target.checked = !e.target.checked;
    toast(`Không lưu được: ${err.message}`);
  }
}

async function saveAuto(e) {
  for (const box of autoBoxes()) if (box !== e.target) box.checked = false;
  try {
    const { auto } = await api('/api/settings/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auto: e.target.checked ? e.target.value : 'off' }),
    });
    for (const box of autoBoxes()) box.checked = auto === box.value;
  } catch (err) {
    loadKinds();
    toast(`Không lưu được: ${err.message}`);
  }
}

// Platforms the manifest says can be synced get their own box next to Game and App (the ids the server's settings use).
const syncable = () => platformList().filter(p => p.syncable);

function renderPlatformBoxes() {
  form.querySelector('input[name="kinds"][value="app"]').closest('.check-row').insertAdjacentHTML('beforeend', syncable().map(p =>
    `<label class="check" title="${esc(p.sources.map(s => s.label).join(' · '))}"><input type="checkbox" name="kinds" value="${esc(p.id)}" checked>${esc(p.label)}</label>`).join(''));
}

export function initSync(metaGetter, finishedCallback) {
  getMeta = metaGetter;
  onFinished = finishedCallback;
  renderPlatformBoxes();
  $('#syncOpen').addEventListener('click', openSyncDialog);
  $('#syncClose').addEventListener('click', () => dialog.close());
  $('#syncCheckAll').addEventListener('click', () => tickCountries(true));
  $('#syncUncheckAll').addEventListener('click', () => tickCountries(false));
  for (const box of kindBoxes()) box.addEventListener('change', saveKinds);
  for (const box of autoBoxes()) box.addEventListener('change', saveAuto);
  $('#syncTabs').addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) showTab(tab.dataset.tab);
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    startSelected(e.submitter?.value === 'orb' ? 'orb' : 'spy');
  });
  form.addEventListener('change', updateStartLabel);
  const initial = getMeta()?.sync;
  if (initial?.running) {
    render(initial);
    poll();
  }
}

const checkedCountries = () => [...form.querySelectorAll('input[name="countries"]:checked')].map(i => i.value);

// The US and the presets first, then any other country synced before.
// Re-rendering keeps the current ticks; the first render ticks every country.
function renderCountries() {
  const days = getMeta()?.countryDays ?? {};
  const list = $('#syncCountries');
  const codes = [DEFAULT_COUNTRY, ...PRESETS, ...Object.keys(days).filter(c => c !== DEFAULT_COUNTRY && !PRESETS.includes(c))];
  const ticked = new Set(list.children.length ? checkedCountries() : codes);
  list.innerHTML = codes.map(c => `<li class="sync-country">
      <label class="check"><input type="checkbox" name="countries" value="${esc(c)}" ${ticked.has(c) ? 'checked' : ''} ${running ? 'disabled' : ''}>
        ${esc(countryLabel(c))}${c === 'cn' ? ' <span class="muted">(chỉ iOS)</span>' : ''}</label>
      <span class="hint">${days[c] ? `Dữ liệu ngày ${esc(days[c])}` : 'Chưa đồng bộ'}</span>
    </li>`).join('');
  updateStartLabel();
}

// Setting .checked fires no change event, so the start label is refreshed here.
function tickCountries(on) {
  for (const box of form.querySelectorAll('input[name="countries"]')) box.checked = on;
  updateStartLabel();
}

function updateStartLabel() {
  const n = checkedCountries().length;
  $('#syncStart').textContent = n ? `Đồng bộ ${n} quốc gia` : 'Đồng bộ';
}

function setFieldError(errorId, message, input) {
  const el = $(errorId);
  el.textContent = message;
  el.hidden = !message;
  input?.setAttribute('aria-invalid', message ? 'true' : 'false');
}

// Every control except Close is locked while a sync runs.
function setDisabled(disabled) {
  for (const el of form.querySelectorAll('input, button:not(#syncClose)')) el.disabled = disabled;
}

function startSelected(source) {
  const countries = checkedCountries();
  setFieldError('#e-countries', countries.length ? '' : 'Chọn ít nhất một quốc gia.');
  if (!countries.length) return form.querySelector('input[name="countries"]').focus();
  start(countries, source);
}

async function start(countries, source) {
  const stores = [...form.querySelectorAll('input[name="stores"]:checked')].map(i => i.value);
  setFieldError('#e-stores', stores.length ? '' : 'Chọn ít nhất một cửa hàng.');
  $('#syncError').hidden = true;
  if (!stores.length) return form.querySelector('input[name="stores"]').focus();

  setDisabled(true);
  try {
    const state = await api('/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // No depth: the server's default, Top 200, is the only depth the dialog syncs.
      body: JSON.stringify({ countries, stores, source }),
    });
    render(state);
    poll();
  } catch (err) {
    $('#syncError').textContent = `Không bắt đầu được: ${err.message}`;
    $('#syncError').hidden = false;
    setDisabled(false);
  }
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    try {
      const state = await api('/api/sync');
      render(state);
      if (state.running) poll();
      else finish(state);
    } catch {
      poll(); // server restarting or busy; keep trying
    }
  }, POLL_MS);
}

// The steps already in the list, so it is only rebuilt when one is added and reading it is not interrupted.
let logged = -1;

function render(state) {
  running = Boolean(state.running);
  const log = state.log ?? [];
  // How far the whole run is: the steps behind it plus how far the one it is on has got, so the bar never falls back.
  const inStep = state.total ? state.done / state.total : 0;
  const pct = state.steps ? Math.min(100, Math.round(((Math.max(state.step, 1) - 1 + inStep) / state.steps) * 100)) : 0;

  setDisabled(running);
  // The trail of a finished run stays until the next one starts.
  $('#syncProgress').hidden = !running && !log.length;
  $('#syncPhase').textContent = state.step ? `Bước ${state.step}/${state.steps} · ${state.phase}` : 'Đang chuẩn bị';
  $('#syncBar').value = pct;
  $('#syncCount').textContent = state.total
    ? `${state.done.toLocaleString('en-US')} / ${state.total.toLocaleString('en-US')}${state.errors ? ` · ${state.errors} lỗi` : ''}`
    : '';
  if (log.length !== logged) {
    logged = log.length;
    $('#syncSteps').innerHTML = log.map(stepHtml).reverse().join('');
  }

  $('#syncOpenLabel').textContent = running ? `Đang đồng bộ ${pct}%` : 'Đồng bộ dữ liệu';
  $('#syncIcon').classList.toggle('is-spinning', running);
  // The sync button sits inside Admin Tools, so the header's button says the progress.
  const adminLabel = running ? `Admin Tools · đang đồng bộ ${pct}%` : 'Admin Tools';
  $('#adminToolsOpen').title = adminLabel;
  $('#adminToolsOpen').setAttribute('aria-label', adminLabel);
}

// A step the run is past: what it got through, and how long it took.
const stepHtml = s => `<li><span>${esc(s.phase)}</span><span class="hint">${s.total ? `${num(s.done)} / ${num(s.total)}` : num(s.done)}${s.errors ? ` · ${num(s.errors)} lỗi` : ''} · ${duration(s.ms)}</span></li>`;

// ---------- history ----------

// Every run is stored with what each source returned, so this list says what a sync collected rather than only
// that it ran. Runs logged before that was recorded still show their totals, without the breakdown.
const SPY_TASK = { charted: 'Game mới từ chart', metrics: 'Doanh thu · lượt tải', catalogue: 'Mở rộng danh mục', monthly: 'Biểu đồ 12 tháng', storeFields: 'Thông tin store', daily: 'Lượt tải ngày' };
const KIND_NAME = { game: 'Game', app: 'App' };
const MINI_PLATFORM = { wx: 'WeChat', dy: 'Douyin' };
const MINI_LIST = { bestseller: 'Doanh thu', popular: 'Phổ biến', most_played: 'Chơi nhiều', new_game: 'Game mới' };
const num = n => Number(n ?? 0).toLocaleString('en-US');

async function loadSyncLog() {
  const list = $('#syncLogList');
  list.innerHTML = '<p class="hint">Đang tải…</p>';
  try {
    const { runs } = await api('/api/sync/history');
    list.innerHTML = runs.length
      ? runs.map((r, i) => runHtml(r, i === 0)).join('')
      : '<p class="hint">Chưa có lần đồng bộ nào được ghi lại.</p>';
  } catch (err) {
    list.innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
  }
}

// Stored in UTC; shown in the viewer's own time, as YYYY-MM-DD HH:mm.
const pad = n => String(n).padStart(2, '0');
const stamp = iso => {
  const d = iso ? new Date(iso) : null;
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '—';
};

// A full sync runs for tens of minutes, so anything past a minute is rounded to whole minutes.
function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} giây`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`;
}

const took = (started, finished) => duration(Date.parse(finished) - Date.parse(started));

function runHtml(r, open) {
  const opts = r.options ?? {};
  const facts = [
    opts.source === 'orb-pull' ? 'Kéo từ orb' : opts.source === 'orb' ? 'Qua orb' : '',
    // Runs before 22/09/2026 synced games only and say nothing of it.
    // Platform ids are booleans in the options (rows from before the refactor use the same keys).
    [...(opts.kinds ?? []).map(k => KIND_NAME[k] ?? k), ...platformList().filter(p => opts[p.id] === true).map(p => p.label)].join(' · '),
    (opts.stores ?? []).map(s => STORE_NAME[s] ?? s).join(' · '),
    (opts.countries ?? []).map(c => c.toUpperCase()).join(', '),
    opts.depth ? `Top ${opts.depth}` : '',
    took(r.started_at, r.finished_at),
  ].filter(Boolean).join(' · ');
  const badge = r.error
    ? '<span class="badge badge-bad">Thất bại</span>'
    : r.errors
      ? `<span class="badge badge-warn">${num(r.errors)} lỗi</span>`
      : '<span class="badge badge-ok">Xong</span>';
  return `<details class="sync-run"${open ? ' open' : ''}>
    <summary><span class="sync-run-time">${stamp(r.started_at)}</span>${badge}<span class="hint">${esc(facts)}</span></summary>
    <div class="sync-run-body">
      ${r.error ? `<p class="field-error">${esc(r.error)}</p>` : ''}
      ${resultHtml(r.result, opts.source)}
    </div>
  </details>`;
}

// What one platform module reported. Most give [{ source | platform, count, error }]; the mini-game lists (rows with
// a `list`) and Steam (one object) keep the shapes they were logged in, as do runs from before the refactor.
function platformRows(p, r) {
  if (Array.isArray(r)) {
    return r.map(m => m.list
      ? [`${MINI_PLATFORM[m.platform] ?? m.platform} · ${MINI_LIST[m.list] ?? m.list}`, `Bảng ngày ${m.day ?? '—'}`, `${num(m.rows)} game`, m.error ?? '']
      : [`${p.label} · ${p.sources.find(s => s.id === (m.source ?? m.platform))?.label ?? m.source ?? m.platform}`, 'Nguồn miễn phí', `${num(m.count)} mục`, m.error ?? '']);
  }
  if (r?.countries) return [[p.label, `Dữ liệu ngày ${r.day ?? '—'} · ${r.countries.length} nước`, `${num(r.lists + (r.charts ?? 0))} bảng · ${num(r.apps)} game`, (r.errors ?? []).join(' · ')]];
  return [];
}

// Charts and details come from the stores' own free endpoints; the three spy tasks are the paid queries.
function resultHtml(result, source) {
  if (!result) return '<p class="hint">Lần đồng bộ này chạy trước khi kết quả từng nguồn được ghi lại.</p>';
  const store = s => STORE_NAME[s] ?? s;
  const publicRows = [
    ...(result.charts ?? []).map(c =>
      [`${store(c.store)} · ${String(c.country).toUpperCase()}`, 'Bảng xếp hạng', `${num(c.ok)} bảng`, c.failed ? `${num(c.failed)} lỗi` : '']),
    ...(result.details ?? []).map(d =>
      [store(d.store), 'Chi tiết game', `${num(d.ok)} / ${num(d.asked)} game`, d.failed ? `${num(d.failed)} lỗi` : '']),
    ...(result.releaseDates ?? []).map(d =>
      [store(d.store), 'Ngày phát hành', `${num(d.ok)} / ${num(d.asked)} quốc gia`, d.failed ? `${num(d.failed)} lỗi` : '']),
    ...platformList().flatMap(p => platformRows(p, result[p.id])),
  ];
  const spyRows = (result.spy ?? []).map(s => [
    store(s.store),
    SPY_TASK[s.task] ?? s.task,
    // The catalogue says games and apps apart; the other tasks count both together.
    s.asked == null ? `${num(s.apps)} ${s.kind === 'app' ? 'app' : 'game'}` : `${num(s.apps)} / ${num(s.asked)} game`,
    s.error ?? '',
  ]);
  const { before, after } = result.credits ?? {};
  const used = Number.isFinite(before) && Number.isFinite(after) ? before - after : null;
  const credits = used == null ? '' : `<p class="hint">Credit: ${num(before)} → ${num(after)}, đã dùng ${num(used)}.</p>`;
  // A run that died before its first source has nothing to break down, only the error above.
  if (!publicRows.length && !spyRows.length) return '<p class="hint">Lần đồng bộ này chưa lấy được gì từ nguồn nào.</p>';
  // A run from orb: what each of its lists gave, and its own sync falling behind.
  const orbRows = (result.orb?.listings ?? []).map(l => [store(l.store), `Orb · ${KIND_NAME[l.kind] ?? l.kind}`, `${num(l.rows)} dòng`, '']);
  if (result.orb?.error) orbRows.push(['Orb', 'Đồng bộ của orb', '', result.orb.error]);
  return `${runTable('Store API công khai', publicRows)}${runTable(source?.startsWith('orb') ? 'Orb' : 'Truy vấn trả phí', [...orbRows, ...spyRows])}${credits}`;
}

function runTable(title, rows) {
  if (!rows.length) return '';
  const cell = (text, i) => `<td class="${i === 2 ? 'num' : i === 3 ? 'sync-run-note' : ''}">${esc(text)}</td>`;
  return `<div class="subsection"><h4>${esc(title)}</h4><div class="panel"><table class="mini-table"><tbody>
    ${rows.map(cells => `<tr>${cells.map(cell).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

function finish(state) {
  if (state.error) {
    $('#syncError').textContent = `Đồng bộ thất bại: ${state.error}`;
    $('#syncError').hidden = false;
    toast('Đồng bộ thất bại. Mở hộp thoại đồng bộ để xem lỗi.');
  } else {
    toast(state.errors ? `Đồng bộ xong. ${state.errors} bảng hoặc game không lấy được.` : 'Đồng bộ xong.');
  }
  // Refreshed meta carries the new data day for the synced countries.
  onFinished().then(renderCountries);
}
