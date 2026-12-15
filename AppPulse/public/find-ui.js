// Header search: finds a game by name or id in three tiers. The database is checked first, which is free; then orb's
// list, also free (the user's call, 28/10/2026). The paid catalogue, which holds far more than the games collected from
// the charts, costs one credit per store per search, so it is only asked when neither has a match, or when the user
// asks for more from the result list.
import { t } from './i18n.js';
import { $, api, compact, esc, iconUrl, isAdmin, storeBadge, toast } from './ui.js';
import { refreshCredits } from './credits.js';
import { favoriteButton } from './account.js';

// Searching the paid source spends credits, so the box is only offered to the owner and the admins. It starts hidden
// in the HTML, so a visitor never sees it flash before this runs; the server refuses /api/discover to them as well.
$('#findInline').hidden = !isAdmin;
const dialog = $('#findDialog');
const results = $('#findResults');
const spyButton = $('#findSpy');
const STORES = ['gp', 'ios'];
let onImported = () => {};
let spyEnabled = false;
let query = '';
let busy = false;

// A Google Play package has dots, an App Store id is all digits; neither would ever match by name.
const looksLikeId = v => /^[a-z][\w.]*\.[\w.]+$/i.test(v) || /^\d{6,}$/.test(v);

const openApp = (store, id) => { location.hash = `#app=${store}:${encodeURIComponent(id)}`; };

function setError(message) {
  const box = $('#e-find');
  box.textContent = message ?? '';
  box.hidden = !message;
}

async function run(e) {
  e.preventDefault();
  const typed = $('#findQuery').value.trim();
  if (!typed) return $('#findQuery').focus();
  await find(typed);
}

async function find(typed) {
  if (busy) return;

  let rows, q;
  try {
    ({ rows, q } = await api(`/api/find?q=${encodeURIComponent(typed)}`));
  } catch (err) {
    return toast(`Không tìm được: ${err.message}`);
  }
  // One game carries exactly that id, so there is nothing to choose: its detail opens straight away.
  const exact = rows.filter(r => r.exact);
  if (exact.length === 1) {
    if (dialog.open) dialog.close();
    return openApp(exact[0].store, exact[0].id);
  }

  // A store link comes back as the id it holds, which orb and the paid search look up.
  query = q;
  $('#findTitle').textContent = `Tìm "${typed}"`;
  setError(null);
  if (!dialog.open) dialog.showModal();
  if (rows.length) {
    render(rows.map(r => ({ ...r, tracked: true })));
    // An id found here needs nothing more; a name might still belong to a game the database lacks.
    spyButton.hidden = !spyEnabled || exact.length > 0;
    return;
  }
  await searchOrb();
}

// The second tier, free: orb's list. Only when it holds nothing does the paid search run by itself; an orb that cannot
// be read does not spend credits, the button offers them.
async function searchOrb() {
  if (busy) return;
  busy = true;
  setError(null);
  spyButton.hidden = true;
  results.innerHTML = '<p class="hint">Đang tìm ở orb…</p>';
  let rows;
  try {
    ({ rows } = await api(`/api/orb-find?q=${encodeURIComponent(query)}`));
  } catch (err) {
    busy = false;
    results.innerHTML = '';
    spyButton.hidden = !spyEnabled;
    return setError(`Không tìm được ở orb: ${err.message}`);
  }
  busy = false;
  if (rows.length) {
    render(rows);
    spyButton.hidden = !spyEnabled || rows.some(r => r.id === query);
  } else if (spyEnabled) {
    await searchSpy();
  } else {
    render(rows, 'Không có game nào khớp.');
  }
}

async function searchSpy() {
  if (busy) return;
  busy = true;
  setError(null);
  spyButton.hidden = true;
  results.innerHTML = '<p class="hint">Đang tìm thêm…</p>';

  // An id belongs to exactly one store, but which one is not worth guessing: asking both also catches an
  // App Store id typed while the Google Play package was meant, and costs one credit either way.
  const body = looksLikeId(query) ? { ids: [query] } : { name: query };
  const settled = await Promise.all(STORES.map(store =>
    api('/api/discover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, store, limit: 50 }),
    }).then(d => ({ store, ...d }), err => ({ store, error: err.message }))));

  busy = false;
  refreshCredits();

  const ok = settled.filter(s => !s.error);
  if (!ok.length) {
    results.innerHTML = '';
    return setError(settled[0].error);
  }
  // Both stores in one list, the bigger earners first, so a cross-platform game shows its two entries together.
  const rows = ok.flatMap(p => p.rows.map(r => ({ ...r, store: p.store })))
    .sort((a, b) => (b.revenue_month ?? -1) - (a.revenue_month ?? -1));
  render(rows, rows.length ? '' : 'Không có game nào khớp.');
}

const TRACKED = '<span class="badge badge-neutral">đang theo dõi</span>';

function render(rows, note) {
  const noteHtml = note ? `<p class="hint">${esc(note)}</p>` : '';
  if (!rows.length) {
    results.innerHTML = noteHtml;
    return;
  }
  // The two figures are compact, so the column they belong to has to be named above them.
  const head = `${noteHtml}
    <div class="find-head">
      <span class="find-text">Game</span>
      <span class="find-num">${esc(t('revenueMonth'))}</span>
      <span class="find-num">${esc(t('downloadsMonth'))}</span>
      <span class="find-tail"></span>
      <span class="find-star"></span>
    </div>`;
  // A game not tracked yet has its own button to track it without opening it (24/09/2026), beside the row's button;
  // a tracked one has the star instead, so a game found, tracked and saved never leaves the list (24/09/2026).
  results.innerHTML = head + rows.map(r => `
    <div class="find-item">
    <button type="button" class="find-row" data-store="${esc(r.store)}" data-id="${esc(r.id)}">
      <img class="find-icon" src="${esc(iconUrl(r.icon, 72))}" alt="" width="32" height="32" loading="lazy">
      <span class="find-text">
        <span class="find-title">${esc(r.title ?? r.id)}</span>
        <span class="find-sub">${storeBadge(r.store)} ${esc(r.developer ?? '')}${r.released ? ` · ${esc(r.released)}` : ''}</span>
      </span>
      <span class="find-num">${!r.revenue_month ? '' : `$${compact(r.revenue_month)}`}</span>
      <span class="find-num">${!r.downloads_month ? '' : compact(r.downloads_month)}</span>
    </button>
    ${r.tracked ? TRACKED
      : `<button type="button" class="btn btn-secondary find-add" data-store="${esc(r.store)}" data-id="${esc(r.id)}" aria-label="Theo dõi ${esc(r.title ?? r.id)}">+ Theo dõi</button>`}
    <span class="find-star">${r.tracked ? favoriteButton(r.store, r.id) : ''}</span>
    </div>`).join('');
}

// A game from the paid source is added to the database first, so it then behaves like any other game in the app; its
// row's + Theo dõi button turns into the tracked badge and its star appears. False when that failed.
async function track(item, store, id) {
  const add = item.querySelector('.find-add');
  if (!add) return true;
  add.disabled = true;
  try {
    const { detailError } = await api('/api/discover/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ store, id }),
    });
    if (detailError) toast(`Đã thêm game, nhưng không lấy được chi tiết từ store: ${detailError}`);
    add.outerHTML = TRACKED;
    item.querySelector('.find-star').innerHTML = favoriteButton(store, id);
    // Adding buys the game's 12-month chart.
    refreshCredits();
    await onImported();
    return true;
  } catch (err) {
    add.disabled = false;
    setError(err.message);
    return false;
  }
}

// Opening a game not tracked yet tracks it first; one already in the database just opens. This dialog stays open
// underneath: the detail drawer opens on top of it, and closing the drawer comes straight back to the result list, so
// several games can be looked at from one search.
async function open(item, store, id) {
  if (!(await track(item, store, id))) return;
  // Searched from inside an open detail, which sits under this dialog: the game opens in that detail instead.
  if ($('#drawer').open) dialog.close();
  openApp(store, id);
}

export function initFind(importedCallback) {
  onImported = importedCallback;
  $('#findInline').addEventListener('submit', run);
  $('#findClose').addEventListener('click', () => dialog.close());
  // A click on the dialog element itself is a click on the backdrop.
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
  spyButton.addEventListener('click', searchSpy);
  results.addEventListener('click', e => {
    const button = e.target.closest('.find-row, .find-add');
    if (!button) return;
    const item = button.closest('.find-item');
    if (button.classList.contains('find-add')) track(item, button.dataset.store, button.dataset.id);
    else open(item, button.dataset.store, button.dataset.id);
  });
}

/** Searches a game from elsewhere in the page, as if typed in the header box; the dialog comes up over the detail. */
export function findGame(q) {
  $('#findQuery').value = q;
  if (dialog.open) dialog.close();
  return find(q);
}

/** The paid search is only offered when the server has a key; the database search works without one. */
export function enableSpySearch(enabled) {
  spyEnabled = enabled;
}
