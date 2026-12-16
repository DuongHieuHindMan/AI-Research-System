// Game detail side panel. Opened through the URL hash (#app=gp:com.example) so it can be deep-linked.
import { favoriteButton } from './account.js';
import { refreshCredits } from './credits.js';
import { findGame } from './find-ui.js';
import { t } from './i18n.js';
import { monthAxis, trendCell, trendHead } from './trend.js';
import { $, api, compact, copyName, COUNTRY_NAMES, dateCell, daysSince, domainLink, esc, flagUrl, full, icon, iconUrl, isAdmin, isOwner, money, NIL, relativeAge, retryImage, safeUrl, STORE_LOGO, STORE_NAME, storeBadge, toast } from './ui.js';

const dialog = $('#drawer');
const body = $('#drawerBody');
let getMeta = () => null;
// Redraws the list behind the drawer once a game is removed from the database.
let onDeleted = () => {};
// Puts a game's Sensor Tower figures just fetched into the list on screen: they fill the list's 0s (listApps).
let onSensorTower = () => {};
// Puts a game's 12-month chart just fetched into the list on screen so the sparkline appears without reloading.
let onMonthly = () => {};
let current = null;
// The mini game the game on screen was opened from ({ href, label }), for the back button.
let miniBack = null;
// Games opened one from another inside the open drawer (a similar game, a search from it): each links back to the one
// it was opened from, and going back steps down this list.
let trail = [];
// The panels on screen, keyed by "<store>:<id>". A game published on both stores gets two.
let panels = new Map();

const appKey = a => `${a.store}:${a.id}`;
const appBase = (store, id) => `/api/apps/${store}/${encodeURIComponent(id)}`;
const panelEl = key => body.querySelector(`[data-app="${CSS.escape(key)}"]`);

export function initDrawer(metaGetter, deletedCallback, sensorTowerCallback, monthlyCallback) {
  getMeta = metaGetter;
  onDeleted = deletedCallback;
  onSensorTower = sensorTowerCallback;
  onMonthly = monthlyCallback ?? (() => {});
  $('#drawerClose').addEventListener('click', () => dialog.close());
  // A click on the dialog element itself is a click on the backdrop.
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (lightbox.open) lightbox.close();
    // A closed dialog stays in the page, so the ad video playing in it would go on being heard.
    for (const video of body.querySelectorAll('video')) video.pause();
    current = null;
    panels.clear();
    developerOrigins.clear();
    if (/^#(app|dev|check)=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  });
  initPairCheck();
  body.addEventListener('click', e => {
    // The publisher's table: a header sorts it, a game not tracked yet is tracked from its button, a row of a tracked
    // game opens that game. The star saves on its own.
    const sort = e.target.closest('[data-dev-sort]');
    if (sort) return sortDeveloper(sort);
    const track = e.target.closest('[data-track]');
    if (track) return trackGame(track);
    const find = e.target.closest('[data-find]');
    if (find) return findGame(find.dataset.find);
    const row = !e.target.closest('a, button') && e.target.closest('tr[data-href]');
    if (row) {
      location.hash = row.dataset.href;
      return;
    }
    // Every control inside a panel acts on that panel's game.
    const holder = e.target.closest('[data-app]');
    const entry = holder && panels.get(holder.dataset.app);
    if (!entry) return;
    const action = e.target.closest('[data-action]');
    if (action) return runAction(entry, action.dataset.action, action);
    const media = e.target.closest('[data-media]');
    if (media) openMedia(entry, Number(media.dataset.media));
    const appleAd = e.target.closest('[data-apple-ad]');
    if (appleAd) openAppleAd(entry, Number(appleAd.dataset.appleAd));
  });
  // Error events do not bubble, so the panel catches its images' failures on the way down.
  body.addEventListener('error', e => {
    if (e.target.tagName !== 'IMG') return;
    // Meta's stills are signed links that expire after some days: the card keeps its text without them.
    if (!retryImage(e.target) && e.target.closest('.meta-ad')) e.target.remove();
  }, true);
  initLightbox();
  window.addEventListener('hashchange', route);
  route();
}

// ---------- on-demand actions (external calls, user triggered) ----------

async function runAction(entry, action, btn) {
  const key = current;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  // A visitor's "Xem biểu đồ" only reads the saved chart back: buying one is the admins'.
  const readOnly = action === 'spy-chart' && !isAdmin;
  try {
    const data = await api(`${appBase(entry.app.store, entry.app.id)}/${readOnly ? 'spy-monthly' : action}`, readOnly ? undefined : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    });
    if (current !== key) return;
    if (action.startsWith('spy-')) {
      renderSpyMonthly(entry, data);
      onMonthly(entry.app, data);
    } else renderEnrich(entry, data);
  } catch (err) {
    if (current !== key) return;
    toast(err.message);
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
  } finally {
    // The call spent credits, or found the plan gone; either way the header balance is out of date.
    if (action.startsWith('spy-') && !readOnly) refreshCredits();
  }
}

// #app=gp:<id> opens a game, #dev=gp:<id> the publisher of that game.
function route(e) {
  // A mini game's panel is minigame-ui.js's, a Steam game's steam-ui.js's, in this same dialog; an answer still on its
  // way here is dropped.
  if (location.hash.startsWith('#mini=') || location.hash.startsWith('#steam=') || location.hash.startsWith('#web=') || location.hash.startsWith('#console=')) {
    current = null;
    return;
  }
  // A game opened from a mini game's Bản app iOS, Steam, Web Game or Console link goes back to that game.
  const from = e?.oldURL ? new URL(e.oldURL).hash : '';
  miniBack = dialog.open && (from.startsWith('#mini=') || from.startsWith('#steam=') || from.startsWith('#web=') || from.startsWith('#console=')) ? { href: from, label: $('#drawerTitle')?.textContent ?? '' } : null;
  if (!dialog.open) trail = [];
  else if (trail.at(-1)?.href === location.hash) trail.pop();
  else if (from.startsWith('#app=') && location.hash.startsWith('#app=')) trail.push({ href: from, label: $('#drawerTitle')?.textContent ?? '' });
  const check = location.hash.match(/^#check=([^,]+),(.+)$/);
  if (check) {
    try {
      return openCheck(decodeURIComponent(check[1]), decodeURIComponent(check[2]));
    } catch {
      // a malformed id falls through to closing the drawer
    }
  }
  const match = location.hash.match(/^#(app|dev)=(gp|ios):(.+)$/);
  let id = null;
  try {
    id = match ? decodeURIComponent(match[3]) : null;
  } catch {
    // malformed hash such as "#app=gp:%" is ignored
  }
  if (!id) {
    if (dialog.open) dialog.close();
  } else if (match[1] === 'dev') openDeveloper(match[2], id);
  else open(match[2], id);
}

// The header's back button, to the view this one was opened from; null hides it.
function setBack(target) {
  const link = $('#drawerBack');
  link.hidden = !target;
  if (!target) return;
  link.href = target.href;
  link.setAttribute('aria-label', `Quay lại ${target.label}`);
  link.title = `Quay lại ${target.label}`;
  $('#drawerBackLabel').textContent = target.label;
}

// Shows a loading skeleton for a new view and returns whether focus was inside the previous one.
// Switching views inside the open drawer (e.g. a publisher's game) replaces the focused element.
function startView(key, label) {
  current = key;
  panels.clear();
  dialog.classList.remove('is-wide');
  const hadFocus = dialog.open && body.contains(document.activeElement);
  if (!dialog.open) dialog.showModal();
  $('#drawerLabel').textContent = label;
  setBack(null);
  body.innerHTML = skeleton();
  body.scrollTop = 0;
  if (hadFocus) $('#drawerClose').focus();
  return hadFocus;
}

async function open(store, id) {
  const key = `${store}:${id}`;
  // A game opened from a publisher's list links back to that list.
  const back = publisher?.key === current ? { href: publisher.href, label: publisher.developer } : miniBack ?? trail.at(-1) ?? null;
  const hadFocus = startView(key, 'Chi tiết game');
  try {
    const main = await api(appBase(store, id));
    if (current !== key) return;
    if (main.app.kind === 'app') $('#drawerLabel').textContent = 'Chi tiết app';
    const entries = await withSibling(main);
    if (current !== key) return;
    panels = new Map(entries.map(e => [appKey(e.app), e]));
    const dual = entries.length > 1;
    dialog.classList.toggle('is-wide', dual);
    setBack(back);
    // Only on the home machine: two games the pairing rules took for one can be told apart for good, and one they
    // missed can be given its other store's listing.
    const other = store === 'gp' ? 'ios' : 'gp';
    const split = !isOwner ? ''
      : dual ? `<div class="detail-split"><button type="button" class="btn btn-secondary" id="splitPair">Tách thành 2 game</button></div>`
        : `<form class="detail-split" id="pairForm"><input name="other" required autocomplete="off" placeholder="Link hoặc id game ${esc(STORE_NAME[other])}" aria-label="Game ${esc(STORE_NAME[other])} để ghép"><button type="submit" class="btn btn-secondary">Ghép</button></form>`;
    // With both stores on screen each ad library shows once: the App Store's in the App Store panel, Meta's in the
    // Google Play one unless its ads promote the App Store listing more (07/10/2026).
    body.innerHTML = `${split}<div class="detail-panels${dual ? ' is-dual is-pair' : ''}">
        ${entries.map((e, i) => `<article class="detail-panel" data-app="${esc(appKey(e.app))}">${render(e, { primary: i === 0, dual, adsSplit: dual })}</article>`).join('')}
      </div>`;
    for (const entry of entries) loadPanelExtras(entry, key);
    if (hadFocus) $('#drawerTitle').focus();
  } catch (err) {
    if (current !== key) return;
    body.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được chi tiết game</h2><p>${esc(err.message)}</p></div>`;
  }
}

// The "N nước khác" under the country bars opens the other countries' bars, and folds them back.
body.addEventListener('click', e => {
  const more = e.target.closest('.country-bars-rest');
  if (!more) return;
  const open = more.getAttribute('aria-expanded') !== 'true';
  more.previousElementSibling.hidden = !open;
  more.setAttribute('aria-expanded', String(open));
  more.textContent = open ? 'Thu gọn' : more.dataset.label;
});

// The +N after a list of linked publishers opens the rest of the list, and folds it back.
body.addEventListener('click', e => {
  const more = e.target.closest('.peers-more');
  if (!more) return;
  const open = more.getAttribute('aria-expanded') !== 'true';
  more.previousElementSibling.hidden = !open;
  more.setAttribute('aria-expanded', String(open));
  more.textContent = open ? 'Thu gọn' : `Xem thêm +${more.dataset.rest}`;
});

body.addEventListener('click', async e => {
  if (!e.target.closest('#splitPair') || panels.size < 2) return;
  const [gp, ios] = ['gp', 'ios'].map(store => [...panels.values()].find(p => p.app.store === store)?.app.id);
  const opened = current;
  try {
    await api('/api/split', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ gp, ios }) });
  } catch (err) {
    return toast(err.message);
  }
  toast('Đã tách thành 2 game');
  if (current === opened) open(...opened.split(/:(.*)/s).slice(0, 2));
});

// Asks every source again for the game and its other store's listing, then shows the game afresh: the owner's only,
// ~11 credits for a game on both stores (14/10/2026). Both panels' buttons do the same.
body.addEventListener('click', async e => {
  const btn = e.target.closest('[data-refresh]');
  const entry = btn && panels.get(btn.closest('[data-app]')?.dataset.app);
  if (!entry) return;
  const opened = current;
  const buttons = [...body.querySelectorAll('[data-refresh]')];
  for (const b of buttons) {
    b.disabled = true;
    b.querySelector('.icon')?.classList.add('is-spinning');
  }
  let result;
  try {
    result = await api(`${appBase(entry.app.store, entry.app.id)}/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  } catch (err) {
    toast(err.message);
  } finally {
    refreshCredits();
  }
  if (current !== opened) return;
  if (!result) {
    for (const b of buttons) {
      b.disabled = false;
      b.querySelector('.icon')?.classList.remove('is-spinning');
    }
    return;
  }
  toast(result.errors.length ? `Lỗi: ${result.errors.join('; ')}` : 'Đã lấy lại thông tin');
  open(...opened.split(/:(.*)/s).slice(0, 2));
});

// Removes the panel's listing from the database, on this machine only (24/09/2026). A game the charts or the catalogue
// still hold comes back with the next sync.
body.addEventListener('click', async e => {
  const btn = e.target.closest('[data-delete]');
  const entry = btn && panels.get(btn.closest('[data-app]')?.dataset.app);
  if (!entry) return;
  const { store, id, title } = entry.app;
  if (!confirm(`Xoá ${title ?? id} (${STORE_NAME[store]}) khỏi database?`)) return;
  try {
    await api(`${appBase(store, id)}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  } catch (err) {
    return toast(err.message);
  }
  toast(`Đã xoá ${title ?? id}`);
  dialog.close();
  onDeleted();
});

// Takes a listing's id from what was pasted: a link of this site (#app=ios:123), a Google Play link (?id=com.x), an
// App Store link (/id123), or the id itself.
const pastedId = text => {
  const value = text.trim();
  const match = value.match(/#app=(?:gp|ios):([^&]+)/) ?? value.match(/[?&]id=([\w.]+)/) ?? value.match(/\/id(\d+)/);
  return match ? decodeURIComponent(match[1]) : value;
};

body.addEventListener('submit', async e => {
  if (e.target.id !== 'pairForm') return;
  e.preventDefault();
  const opened = current;
  const [store, id] = opened.split(/:(.*)/s);
  const other = pastedId(e.target.elements.other.value);
  const pair = store === 'gp' ? { gp: id, ios: other } : { gp: other, ios: id };
  try {
    await api('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pair) });
  } catch (err) {
    return toast(err.message);
  }
  toast('Đã ghép thành 1 game');
  if (current === opened) open(store, id);
});

// ---------- pair check (home machine only) ----------

// The lone Google Play and App Store listings of one title, one pair at a time side by side, for the studio to say
// whether they are one game (22/09/2026). The list comes from the server once per round; a verdict takes the pair
// off it and moves on to the next one.
let checkList = null;
const checkKey = (gp, ios) => `check:${gp},${ios}`;
const checkHref = ({ gp, ios }) => `#check=${encodeURIComponent(gp)},${encodeURIComponent(ios)}`;
const CHECK_GROUP = { near: 'phát hành cách nhau ≤ 30 ngày', far: 'phát hành cách xa', multi: 'nhiều bản iOS cùng tên' };

function initPairCheck() {
  const button = $('#pairCheckOpen');
  button.hidden = !isOwner;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      checkList = (await api('/api/pair-check')).rows;
    } catch (err) {
      return toast(err.message);
    } finally {
      button.disabled = false;
    }
    if (!checkList.length) return toast('Không còn cặp nào cần kiểm tra');
    location.hash = checkHref(checkList[0]);
  });
  body.addEventListener('click', e => {
    const verdict = e.target.closest('[data-verdict]');
    if (verdict) return judgePair(verdict.dataset.verdict);
    const step = e.target.closest('[data-check-step]');
    if (step) stepCheck(Number(step.dataset.checkStep));
  });
  // On the document: a verdict redraws the panels and the focus drops out of the dialog with them.
  document.addEventListener('keydown', e => {
    if (!dialog.open || lightbox.open || !current?.startsWith('check:') || e.target.closest?.('input, textarea')
      || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'g') judgePair('pair');
    else if (key === 'k') judgePair('no');
    else if (e.key === 'ArrowRight') stepCheck(1);
    else if (e.key === 'ArrowLeft') stepCheck(-1);
    else return;
    e.preventDefault();
  });
}

const checkIndex = () => checkList?.findIndex(p => checkKey(p.gp, p.ios) === current) ?? -1;

function stepCheck(by) {
  const at = checkIndex();
  const next = at < 0 ? null : checkList[at + by];
  if (next) location.hash = checkHref(next);
}

async function judgePair(verdict) {
  const at = checkIndex();
  if (at < 0) return;
  const { gp, ios } = checkList[at];
  try {
    await api('/api/pair-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ gp, ios, verdict }) });
  } catch (err) {
    return toast(err.message);
  }
  toast(verdict === 'pair' ? 'Đã ghép thành 1 game' : 'Đã đánh dấu không phải cặp');
  // A listing is in one pair at most, so a pair made takes every other pair of either listing off the list too.
  checkList = checkList.filter((p, i) => i !== at && (verdict !== 'pair' || (p.gp !== gp && p.ios !== ios)));
  const next = checkList[Math.min(at, checkList.length - 1)];
  if (next) location.hash = checkHref(next);
  else {
    toast('Đã kiểm tra hết các cặp');
    dialog.close();
  }
}

async function openCheck(gp, ios) {
  const key = checkKey(gp, ios);
  const hadFocus = startView(key, 'Kiểm tra cặp');
  try {
    // A link opened straight into a pair still gets the list, so the arrows and the count work.
    checkList ??= (await api('/api/pair-check')).rows;
    const entries = await Promise.all([api(appBase('gp', gp)), api(appBase('ios', ios))]);
    if (current !== key) return;
    panels = new Map(entries.map(e => [appKey(e.app), e]));
    dialog.classList.add('is-wide');
    const at = checkIndex();
    const where = at < 0 ? '' : `Cặp ${at + 1}/${checkList.length} · ${CHECK_GROUP[checkList[at].group]}`;
    body.innerHTML = `<div class="check-bar">
        <span class="check-where">${esc(where)}</span>
        <span class="check-signals" id="checkSignals">Đang so mô tả và ảnh…</span>
        <button type="button" class="btn btn-secondary btn-square" data-check-step="-1" aria-label="Cặp trước" title="Cặp trước (phím ←)" ${at > 0 ? '' : 'disabled'}>&lsaquo;</button>
        <button type="button" class="btn btn-secondary btn-square" data-check-step="1" aria-label="Bỏ qua, sang cặp sau" title="Bỏ qua, sang cặp sau (phím →)" ${at >= 0 && at < checkList.length - 1 ? '' : 'disabled'}>&rsaquo;</button>
        <button type="button" class="btn btn-secondary" data-verdict="no" title="Phím K">Không phải cặp</button>
        <button type="button" class="btn btn-primary" data-verdict="pair" title="Phím G">Ghép</button>
      </div>
      <div class="detail-panels is-dual">
        ${entries.map((e, i) => `<article class="detail-panel" data-app="${esc(appKey(e.app))}">${render({ ...e, sibling: null }, { primary: i === 0, dual: true })}</article>`).join('')}
      </div>`;
    for (const entry of entries) loadPanelExtras(entry, key);
    if (hadFocus) $('#drawerTitle')?.focus();
    loadCheckSignals(gp, ios, key);
  } catch (err) {
    if (current !== key) return;
    body.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được cặp game</h2><p>${esc(err.message)}</p></div>`;
  }
}

// What the server finds alike in the two listings, in the bar once it has compared them; a strong sign is marked.
async function loadCheckSignals(gp, ios, key) {
  let text;
  try {
    const { description, screenshots, studioPairs } = await api(`/api/pair-check/signals?gp=${encodeURIComponent(gp)}&ios=${encodeURIComponent(ios)}`);
    const parts = [
      description === null ? null : { text: `Mô tả trùng ${Math.round(description * 100)}%`, strong: description >= 0.2 },
      screenshots === null ? null : { text: `Ảnh trùng ${screenshots}`, strong: screenshots >= 2 },
      { text: `2 studio đã có ${studioPairs} cặp chung`, strong: studioPairs >= 2 },
    ].filter(Boolean);
    text = parts.map(p => `<span${p.strong ? ' class="is-strong"' : ''}>${esc(p.text)}</span>`).join(' · ');
  } catch (err) {
    text = esc(err.message);
  }
  if (current === key) $('#checkSignals').innerHTML = text;
}

// The same game on the other store is shown next to this one instead of behind a switch link,
// always with Google Play on the left. A sibling that fails to load just leaves one panel.
async function withSibling(main) {
  if (!main.sibling) return [main];
  const other = await api(appBase(main.sibling.store, main.sibling.id)).catch(() => null);
  if (!other) return [main];
  return main.app.store === 'gp' ? [main, other] : [other, main];
}

// Everything a panel needs beyond the database row, each request filling in its own boxes; the ad libraries' only when
// the panel has their sections.
function loadPanelExtras(entry, key) {
  const base = appBase(entry.app.store, entry.app.id);
  api(`${base}/enrich`).catch(() => null).then(data => {
    if (current === key) renderEnrich(entry, data);
  });
  // Sensor Tower is still called for the top countries box in the overview, which the paid source does not cover,
  // and for the month's revenue and downloads the paid source has no figure for.
  // AppMagic is called for its tags either way; its figures only show without the paid source's.
  loadEstimate(entry, base, key, 'sensortower');
  loadEstimate(entry, base, key, 'appmagic');
  // The ad libraries' answers come with the game when the server has them, and are asked for only when it has none or
  // they are due, in which case the server looks them up again behind the old ones.
  for (const [action, cached, draw] of [['meta-ads', entry.metaAds, renderMetaAds], ['apple-ads', entry.appleAds, renderAppleAds]]) {
    if (!adSection(entry, action)) continue;
    if (cached) draw(entry, cached);
    if (cached && !cached.stale) continue;
    api(`${base}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null).then(data => {
      if (current === key && !cached) draw(entry, data);
    });
  }
  // Opening a panel never fetches the 12-month chart: it shows a "Xem biểu đồ" button, and only the click asks for it
  // (user, 16/12/2026).
  renderSpyOpenButton(entry);
}

const CHART_MAX_AGE_DAYS = 7; // the server's CHART_MAX_AGE_MS: older than this, a click buys the chart again

// The 12-month chart's button, before it is asked for. A click on it (spy-chart) leaves the choice to the server: a
// chart fetched within the week is read back from the database at no cost, a missing or older one is fetched anew.
// A visitor cannot buy one, so only a game with a chart already saved gets the button, which then reads it back.
function renderSpyOpenButton(entry) {
  const slot = panelEl(appKey(entry.app))?.querySelector('.spy-monthly');
  if (!slot) return;
  const m = entry.app.monthly;
  const saved = Boolean(m && (Array.isArray(m.months) || (Array.isArray(m.daily) ? m.daily.length : m.daily?.ipd?.length)));
  if (!isAdmin && !saved) {
    slot.innerHTML = '';
    return;
  }
  let note = 'Chưa có biểu đồ. Mở lần đầu sẽ lấy mới từ AppstoreSpy (tốn credit).';
  if (saved) {
    // The oldest part decides, as each part is fetched again once it is over a week old.
    const times = [m.fetchedAt, m.daily ? (m.dailyFetchedAt ?? m.fetchedAt) : null].map(at => Date.parse(at ?? '')).filter(Number.isFinite);
    const oldest = times.length ? Math.min(...times) : NaN;
    const ageDays = Number.isFinite(oldest) ? (Date.now() - oldest) / 86_400_000 : Infinity;
    const when = Number.isFinite(oldest) ? new Date(oldest).toLocaleDateString('vi-VN') : '';
    note = !isAdmin ? `Lấy lần cuối ${when}.`
      : ageDays < CHART_MAX_AGE_DAYS ? `Lấy lần cuối ${when}, còn mới: mở không tốn credit.`
        : `Lấy lần cuối ${when}, đã quá ${CHART_MAX_AGE_DAYS} ngày: mở sẽ lấy mới (tốn credit).`;
  }
  slot.innerHTML = `<h3>Doanh thu và lượt tải 12 tháng</h3>
    <div class="section-actions">
      <p class="hint">${esc(note)}</p>
      <button type="button" class="btn btn-secondary" data-action="spy-chart">Xem biểu đồ</button></div>`;
}

function skeleton() {
  const line = w => `<span class="skeleton" style="width:${w}%"></span>`;
  return `<div class="detail-skeleton" aria-hidden="true">${line(40)}${line(25)}${line(90)}${line(80)}${line(85)}${line(60)}</div>`;
}

const categoryLabel = key => (key === 'all' ? 'Tất cả game' : getMeta()?.categories.find(c => c.key === key)?.label ?? key);

function kpi(label, value, note = '') {
  return `<div class="kpi"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${value}</div>${note ? `<div class="kpi-note">${note}</div>` : ''}</div>`;
}

// Boxes in fixed rows, so a box left out for lack of data leaves a gap in its own row instead of pulling the next
// row's boxes up. Rows are joined without whitespace: a row whose boxes are all gone is :empty and collapses.
const kpiRows = (rows, cls = '') =>
  `<div class="kpi-rows">${rows.map(boxes => `<div class="kpis${cls ? ` ${cls}` : ''}">${boxes.join('')}</div>`).join('')}</div>`;

function screenshotUrl(url, height) {
  const safe = safeUrl(url);
  if (safe.includes('googleusercontent.com') && !safe.includes('=')) return `${safe}=h${height}`;
  // Steam's screenshots come in sizes named in the file (the Steam panel, 28/09/2026).
  if (/steamstatic\.com\/.+\/ss_[0-9a-f]+\.jpg$/.test(safe)) return safe.replace(/\.jpg$/, height > 440 ? '.1920x1080.jpg' : '.600x338.jpg');
  return safe;
}

// ---------- screenshots and the Google Play promo video ----------

// Google Play publishes the listing's trailer as a YouTube link, either /embed/<id> or watch?v=<id>.
const youtubeId = url => safeUrl(url).match(/(?:\/embed\/|[?&]v=)([A-Za-z0-9_-]{11})/)?.[1] ?? null;

// The trailer first, then the screenshots. Same list for the thumbnails and the viewer. `clip`: a Steam game's short
// mp4 with its poster, played in the viewer itself.
function mediaItems(app) {
  const d = app.detail ?? {};
  const video = youtubeId(d.video);
  const clip = safeUrl(d.clip?.mp4);
  const shots = (d.screenshots ?? []).map(safeUrl).filter(Boolean).slice(0, 10);
  return [...(video ? [{ video }] : clip ? [{ clip, poster: safeUrl(d.clip.poster) }] : []), ...shots.map(url => ({ url }))];
}

export function mediaSection(app) {
  const media = mediaItems(app);
  if (!media.length) return '';
  let shotNo = 0;
  const thumbs = media.map((m, i) => {
    if (m.video || m.clip) {
      const poster = m.video ? `https://i.ytimg.com/vi/${esc(m.video)}/hqdefault.jpg` : esc(m.poster);
      return `<button type="button" class="shot shot-video" data-media="${i}" aria-label="Xem video giới thiệu">
        ${poster ? `<img src="${poster}" alt="" loading="lazy" decoding="async">` : ''}
        <span class="shot-play">${icon('play')}</span></button>`;
    }
    shotNo += 1;
    return `<button type="button" class="shot" data-media="${i}" aria-label="Phóng to ảnh chụp màn hình ${shotNo}">
      <img src="${esc(screenshotUrl(m.url, 440))}" alt="" loading="lazy" decoding="async"></button>`;
  }).join('');
  const title = media[0].video || media[0].clip ? 'Video và ảnh chụp màn hình' : 'Ảnh chụp màn hình';
  return `<section class="section"><h3>${title}</h3>
    <div class="shots" tabindex="0" aria-label="${title}, cuộn ngang để xem thêm">${thumbs}</div></section>`;
}

const lightbox = $('#lightbox');
let mediaList = [];
let mediaIndex = 0;
let mediaTitle = '';

function initLightbox() {
  $('#lightboxClose').addEventListener('click', () => lightbox.close());
  $('#lightboxPrev').addEventListener('click', () => showMedia(mediaIndex - 1));
  $('#lightboxNext').addEventListener('click', () => showMedia(mediaIndex + 1));
  // The dialog fills the viewport, so a click that lands on it rather than the image or a button is outside the image.
  lightbox.addEventListener('click', e => {
    if (e.target === lightbox) lightbox.close();
  });
  lightbox.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') showMedia(mediaIndex - 1);
    if (e.key === 'ArrowRight') showMedia(mediaIndex + 1);
  });
  // Dropping the iframe stops the video, which otherwise keeps playing behind the closed dialog. The image goes too:
  // the element is reused, and it keeps painting the last game's picture until the next one has loaded.
  lightbox.addEventListener('close', () => {
    stopVideo();
    $('#lightboxImg').removeAttribute('src');
  });
  $('#lightboxImg').addEventListener('error', e => retryImage(e.target));
}

export function openMedia(entry, index) {
  openMediaList(mediaItems(entry.app), entry.app.title ?? '', index);
}

function openMediaList(list, title, index) {
  mediaList = list;
  mediaTitle = title;
  $('#lightboxPrev').hidden = $('#lightboxNext').hidden = mediaList.length < 2;
  showMedia(index);
  lightbox.showModal();
}

// An App Store ad's preview video, or its still when it has none (src/sources/appleads.js).
function openAppleAd(entry, index) {
  const items = (entry.appleAdsShown ?? []).map(ad => (ad.video ? { clip: ad.video, hls: true, poster: ad.image } : { url: ad.image }));
  if (items[index]) openMediaList(items, entry.app.title ?? '', index);
}

// Apple's preview videos are HLS (.m3u8), which Chrome does not play by itself (measured 07/10/2026): hls.js plays
// them, loaded the first time one is opened.
let hlsLib = null;
let hls = null;
const loadHls = () => (hlsLib ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
  script.onload = () => resolve(window.Hls);
  script.onerror = () => {
    hlsLib = null;
    reject(new Error('Không tải được trình phát video'));
  };
  document.head.append(script);
}));

async function playHls(player, url) {
  const Hls = await loadHls().catch(err => toast(err.message));
  // Closed, or moved on to another item, while the player loaded.
  if (!Hls || player.hidden || player.dataset.hls !== url) return;
  hls = new Hls();
  hls.loadSource(url);
  hls.attachMedia(player);
}

function stopVideo() {
  hls?.destroy();
  hls = null;
  for (const player of [$('#lightboxVideo'), $('#lightboxClip')]) {
    player.hidden = true;
    player.removeAttribute('src');
  }
  delete $('#lightboxClip').dataset.hls;
  $('#lightboxClip').removeAttribute('poster');
  $('#lightboxClip').load();
}

// Wraps around at both ends.
function showMedia(index) {
  mediaIndex = (index + mediaList.length) % mediaList.length;
  const item = mediaList[mediaIndex];
  const img = $('#lightboxImg');
  if (item.video || item.clip) {
    img.hidden = true;
    img.removeAttribute('src');
    stopVideo();
    const player = item.video ? $('#lightboxVideo') : $('#lightboxClip');
    player.hidden = false;
    if (item.hls) {
      player.dataset.hls = item.clip;
      const poster = safeUrl(item.poster);
      if (poster) player.poster = poster;
      playHls(player, item.clip);
    } else player.src = item.video ? `https://www.youtube.com/embed/${item.video}?autoplay=1&rel=0` : item.clip;
  } else {
    stopVideo();
    img.src = screenshotUrl(item.url, 1600);
    img.alt = `Ảnh chụp màn hình ${mediaIndex + 1} của ${mediaTitle}`;
    img.hidden = false;
  }
  $('#lightboxCount').textContent = `${mediaIndex + 1} / ${mediaList.length}`;
}

// ---------- estimates: last month from Sensor Tower, last 30 days from AppMagic ----------

// AppMagic ignores the slug segment of an app URL, but the page does not open without one.
const slug = title => (title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';

const ESTIMATES = {
  sensortower: {
    name: 'Sensor Tower',
    logo: '/img/sensortower.svg',
    url: a => `https://app.sensortower.com/overview/${encodeURIComponent(a.id)}?country=US`,
    note: a => `Tháng trước, toàn cầu, riêng bản ${STORE_NAME[a.store]}. Doanh thu trước phí cửa hàng.`,
    // Sensor Tower rounds its figures and reports anything under 5K as 1,000, shown as no figure (the user asked,
    // 28/09/2026), as the tables do.
    format: (n, unit) => (n < 5000 ? NIL : `${unit}${compact(n)}`),
    boxes: [['revenue', 'Doanh thu tháng trước'], ['downloads', 'Lượt tải tháng trước']],
  },
  appmagic: {
    name: 'AppMagic',
    logo: '/img/appmagic.png',
    url: a => `https://appmagic.rocks/${a.store === 'gp' ? 'google-play' : 'iphone'}/${slug(a.title)}/${encodeURIComponent(a.id)}`,
    note: () => '30 ngày gần nhất, toàn cầu, gộp mọi bản iOS và Android. Doanh thu đã trừ phí cửa hàng và thuế. Số tối thiểu.',
    // AppMagic gives lower bounds. Its floor, "> 1", says nothing, so it shows as no figure (the user asked,
    // 02/10/2026).
    format: (n, unit) => (n <= 1 ? NIL : `&gt; ${unit}${compact(n)}`),
    boxes: [['revenue', 'Doanh thu 30 ngày'], ['downloads', 'Lượt tải 30 ngày']],
  },
};

// Placeholder box, filled or removed once its source answers. With `logo`, the source's logo sits in its top right
// corner, for a box standing in among the paid figures.
const estimateKpi = (source, field, label, logo = false) => `<div class="kpi" data-source="${source}" data-field="${field}">${logo
  ? `<img class="kpi-logo" src="${ESTIMATES[source].logo}" alt="" title="${ESTIMATES[source].name}" width="16" height="16">` : ''}<div class="kpi-label">${esc(label)}</div>
  <div class="kpi-value"><span class="skeleton" style="width:60%"></span></div></div>`;

// Logo and link to the game on the source site, then the source's boxes unless they sit in the overview already. Only
// rendered without the paid figures: with them these free estimates are the weaker number (rounded, or a lower bound).
function estimateBlock(source, a, withBoxes = true) {
  const { name, logo, url, note, boxes } = ESTIMATES[source];
  return `<section class="section source" data-source="${source}">
    <div class="source-head">
      <a class="source-link" href="${esc(url(a))}" target="_blank" rel="noopener noreferrer"><img class="source-logo" src="${logo}" alt="" width="20" height="20">${name}${icon('external')}</a>
      <span class="hint">${esc(note(a))}</span>
    </div>
    ${withBoxes ? `<div class="kpis">${boxes.map(([field, label]) => estimateKpi(source, field, label)).join('')}</div>` : ''}
  </section>`;
}

const _rn = new Intl.DisplayNames(['vi'], { type: 'region' });
const regionNames = { of: c => { try { return /^[A-Za-z]{2}$/.test(c) ? _rn.of(c.toUpperCase()) : c; } catch { return c; } } };
// Flag images rather than emoji, which Windows does not draw as flags. The country name shows on hover.
function countryItem(code) {
  const name = esc(COUNTRY_NAMES[code.toLowerCase()] ?? regionNames.of(code));
  return `<li><img class="flag" src="${esc(flagUrl(code))}" alt="${name}" title="${name}" width="28" height="21" loading="lazy"></li>`;
}

// The publisher's country, from its Google Play legal address, as a flag named on hover.
function publisherFlag(code) {
  if (!code) return '';
  const name = esc(COUNTRY_NAMES[code.toLowerCase()] ?? regionNames.of(code));
  return `<img class="dev-flag" src="${esc(flagUrl(code))}" alt="${name}" title="${name}" width="20" height="15" loading="lazy">`;
}

async function loadEstimate(entry, base, key, source) {
  let data = null;
  try {
    data = await api(`${base}/${source}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  } catch {
    // no data: the boxes are removed below
  }
  // A fetch older than a minute came from the cache and changes nothing in the list. Games only, as on the server.
  if (source === 'sensortower' && entry.app.kind === 'game' && Date.now() - Date.parse(data?.fetched_at) < 60_000) {
    onSensorTower(entry.app, data);
  }
  if (current !== key) return;
  renderEstimate(entry, source, data);
  if (source === 'appmagic') {
    renderTags(entry, data?.tags);
    renderFirstAd(entry, data?.first_ad);
  }
}

// The day AppMagic first saw the game's own ads, and how long after release; the row goes when it has none.
const AD_DATA_START = '2021-11-01';
function renderFirstAd(entry, day) {
  const cell = panelEl(appKey(entry.app))?.querySelector('[data-first-ad]');
  if (!cell) return;
  if (!day) return cell.closest('tr').remove();
  // AppMagic's ad data starts on 2021-11-01, so that day means "already advertising then", not a first day.
  if (day <= AD_DATA_START) {
    cell.outerHTML = 'Trước 11/2021';
    return;
  }
  const released = entry.app.released;
  const after = released && day >= released ? Math.round((Date.parse(day) - Date.parse(released)) / 86_400_000) : null;
  cell.outerHTML = `${esc(day)} (${esc(ageInBrackets(day))})${after != null ? ` · ${after} ngày sau phát hành` : ''}`;
}

// A placeholder in the detail head, filled once AppMagic answers.
// The age rating leads the row; the genres and tags follow. "Everyone" says nothing, so it is left out.
const tagsRow = a => `<div class="detail-badges detail-tags">${a.content_rating && a.content_rating !== 'Everyone'
  ? `<span class="badge badge-neutral">${esc(a.content_rating)}</span>` : ''}<span class="skeleton" style="width:40%"></span></div>`;

// AppMagic's genre and tags are finer than the stores' (Midcore · Strategy › 4X Strategy). The store's stand in
// for whatever AppMagic has none of; the head is the only place they show (the info table dropped them, 06/10/2026).
function renderTags(entry, tags) {
  const root = panelEl(appKey(entry.app));
  if (!root) return;
  const a = entry.app;
  // Apps have none of the game categories, only the store's own genre.
  const storeGenre = (a.categories ?? []).map(categoryLabel).join(', ') || (a.genre ?? '');
  const genres = tags?.meta.length || tags?.genres.length ? [...tags.meta, ...tags.genres.map(chain => chain.join(' › '))]
    : storeGenre ? [storeGenre] : [];
  const other = tags?.other.length ? tags.other : a.tags ?? [];

  const row = root.querySelector('.detail-tags');
  const slot = row?.querySelector('.skeleton');
  if (slot) slot.outerHTML = [...genres.map(g => `<span class="badge badge-neutral">${esc(g)}</span>`),
    ...other.map(o => `<span class="badge badge-outline">${esc(o)}</span>`)].join('');
  if (row && !row.children.length) row.remove();
}

function renderEstimate(entry, source, data) {
  const root = panelEl(appKey(entry.app));
  if (!root) return;
  for (const box of root.querySelectorAll(`.kpi[data-source="${source}"]`)) {
    const { field } = box.dataset;
    const value = data?.[field];
    if (value == null || value.length === 0) {
      // The overview keeps every box, "—" when the source has nothing (13/10/2026); the source's own block drops it.
      if (box.closest('.source')) box.remove();
      else {
        box.querySelector('.kpi-logo')?.remove();
        box.querySelector('.kpi-value').innerHTML = NIL;
      }
      continue;
    }
    box.querySelector('.kpi-value').outerHTML = field === 'top_countries'
      ? `<ul class="flag-list">${value.map(countryItem).join('')}</ul>`
      : `<div class="kpi-value">${ESTIMATES[source].format(value, field === 'revenue' ? '$' : '')}</div>`;
    box.title = `Lấy lúc ${data.fetched_at.slice(0, 16).replace('T', ' ')}`;
  }
  // With no figures the block keeps only its link.
  const block = root.querySelector(`.source[data-source="${source}"]`);
  if (block && !block.querySelector('.kpi')) block.querySelector('.kpis')?.remove();
}

// ---------- publisher view: every game of a game's developer ----------

// Kept while the page is open, so going back from a game to its publisher does not reload the store page.
const developerRequests = new Map();
// The publisher view last rendered, for the back link of the games opened from it.
let publisher = null;
// Where each publisher view was opened from, while the drawer stays open: a publisher opened from another one (a linked
// store, an AdMob peer) goes back to it, and that one to where it came from.
const developerOrigins = new Map();

async function openDeveloper(store, id) {
  const key = `dev:${store}:${id}`;
  // Opened from the pair check, the back link returns to that pair, and still does after a visit to one of the
  // publisher's games; opened from another publisher, to that publisher; otherwise it goes to the game the publisher
  // was opened from.
  const [gp, ios] = current?.startsWith('check:') ? current.slice('check:'.length).split(',') : [];
  const from = publisher?.key === current && current !== key ? publisher : null;
  // Going back to a publisher is not opening it from the one just left.
  const backTo = from && developerOrigins.get(from.key)?.key === key;
  const origin = gp ? { href: checkHref({ gp, ios }), label: 'Ghép cặp Store' }
    : from && !backTo ? { key: from.key, href: from.href, label: from.developer }
      : developerOrigins.get(key) ?? (publisher?.key === key ? publisher.origin : null);
  if (origin) developerOrigins.set(key, origin);
  const hadFocus = startView(key, 'Nhà phát hành');
  // The games table needs the width.
  dialog.classList.add('is-wide');
  let request = developerRequests.get(key);
  if (!request) {
    request = api(`${appBase(store, id)}/developer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    developerRequests.set(key, request);
    request.catch(() => developerRequests.delete(key));
  }
  try {
    const data = await request;
    if (current !== key) return;
    // Coming back from one of its games keeps the order the table was left in.
    const sort = publisher?.key === key ? publisher.sort : { id: 'revenue', dir: 'desc' };
    publisher = { key, href: `#dev=${store}:${encodeURIComponent(id)}`, developer: data.developer, store, games: data.games, sort, origin, data };
    setBack(origin ?? { href: `#app=${store}:${encodeURIComponent(id)}`, label: data.app.title });
    body.innerHTML = renderDeveloper(data);
    if (hadFocus) $('#drawerTitle').focus();
  } catch (err) {
    if (current !== key) return;
    body.innerHTML = `<div class="state">${icon('alert')}<h2>Không tải được danh sách game của nhà phát hành</h2><p>${esc(err.message)}</p></div>`;
  }
}

// The publishers whose Google Play games are paid into the same AdMob account (src/linked-accounts.js), the biggest first.
const ADMOB_PEERS = 6;
// Past ADMOB_PEERS the rest sits hidden behind a +N button that opens it (and folds it back).
function admobPeerLinks(peers) {
  const link = p => `<a href="#dev=${p.store}:${encodeURIComponent(p.id)}">${esc(p.developer)}</a>`;
  const shown = peers.slice(0, ADMOB_PEERS).map(link).join(', ');
  if (peers.length <= ADMOB_PEERS) return shown;
  const rest = peers.length - ADMOB_PEERS;
  return `${shown}<span class="peers-rest" hidden>, ${peers.slice(ADMOB_PEERS).map(link).join(', ')}</span> `
    + `<button type="button" class="peers-more" aria-expanded="false" data-rest="${rest}">Xem thêm +${rest}</button>`;
}

function renderDeveloper({ developer, url, storeError, app, country, games, admob }) {
  const storeName = STORE_NAME[app.store];
  const storeUrl = safeUrl(url);
  const tracked = games.filter(g => g.tracked).length;
  // Added up over the games that have the figure, which are the tracked ones; a box none of them has is left out.
  const box = (label, field, format, colour) => {
    const total = games.reduce((sum, g) => (g[field] == null ? sum : (sum ?? 0) + g[field]), null);
    return total == null ? '' : spyKpi(label, total, format, colour);
  };
  const table = games.length
    ? `<div class="table-wrap"><table class="data-table dev-table" aria-label="Game của ${esc(developer)}">
        <thead><tr>${developerHead(publisher.sort, app.store)}</tr></thead>
        <tbody>${developerRows(games, app.store, publisher.sort, false, publisher.order)}</tbody>
      </table></div>`
    : '<div class="panel"><p class="empty-note">Không tìm thấy game nào.</p></div>';
  return `
    <div class="detail-head">
      <div class="detail-main">
        <div class="detail-title-row"><h2 class="detail-title" id="drawerTitle" tabindex="-1">${esc(developer)}</h2>${publisherFlag(country)}</div>
        <div class="detail-badges">${storeBadge(app.store)}<span class="badge badge-neutral">${games.length} game · ${tracked} đang theo dõi</span></div>
        ${storeUrl ? `<div class="detail-links"><a href="${esc(storeUrl)}" target="_blank" rel="noopener noreferrer">Mở trang nhà phát hành trên ${storeName}${icon('external')}</a></div>` : ''}
        ${admob?.peers.length ? `<p class="detail-admob">Store chung AdMob: ${admobPeerLinks(admob.peers)}</p>` : ''}
      </div>
    </div>
    ${kpiRows([
      [box(t('downloadsTotal'), 'installs', compact), box(t('revenueTotal'), 'revenue_lifetime', usd)],
      [box(t('downloadsMonth'), 'downloads_month', compact, 'downloads'), box(t('revenueMonth'), 'revenue_month', usd, 'revenue')],
    ], 'is-pair')}
    ${storeError ? `<p class="hint dev-note">Không đọc được trang nhà phát hành trên ${storeName} (${esc(storeError)}), nên chỉ có game đã có trong dữ liệu.</p>` : ''}
    ${table}`;
}

// Adds one of the publisher's games to the database (the paid source's figures and 12-month chart, 4 credits), then
// draws the view again with its figures and its star.
async function trackGame(btn) {
  const key = current;
  const { store, data } = publisher;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  try {
    const { game } = await api('/api/track', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ store, id: btn.dataset.track, country: data.app.country }),
    });
    // The row keeps its place, so that its figures can be read where the click was; the table sorts again when opened next.
    publisher.order ??= sortedGames(publisher.games, publisher.sort).map(g => g.id);
    data.games = publisher.games = data.games.map(g => (g.id === game.id ? { ...g, ...game } : g));
    if (current === key) body.innerHTML = renderDeveloper(data);
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
  } finally {
    refreshCredits();
  }
}

// A tracked game opens its detail, any other game its store page. At the end of the cell a tracked game has its star,
// any other game, on the home machine, a button to track it, or in a similar list (find) to search it.
function developerGameCell(g, store, find) {
  const storeUrl = safeUrl(g.url);
  const title = g.tracked
    ? `<a class="game-title" href="#app=${store}:${encodeURIComponent(g.id)}" title="${esc(g.title)}">${esc(g.title)}</a>`
    : storeUrl
      ? `<a class="game-title" href="${esc(storeUrl)}" target="_blank" rel="noopener noreferrer" title="Mở trên ${STORE_NAME[store]}">${esc(g.title)}${icon('external')}</a>`
      : `<span class="game-title">${esc(g.title)}</span>`;
  // The store logo carries no text, so it keeps the store's name as its alt and tooltip.
  const storeName = esc(STORE_NAME[store]);
  return `<div class="game">
    <img class="game-icon" src="${esc(iconUrl(g.icon, 72))}" alt="" width="36" height="36" loading="lazy" decoding="async">
    <div class="game-text"><div class="game-head"><img class="game-store" src="${STORE_LOGO[store]}" alt="${storeName}" title="${storeName}" width="14" height="14">${title}</div>${g.tracked ? '' : '<div class="game-sub" title="Game chưa lọt bảng xếp hạng nào đã đồng bộ">Chưa theo dõi</div>'}</div>
    ${g.tracked ? favoriteButton(store, g.id)
      : !isAdmin ? ''
        : find ? `<button type="button" class="favorite-btn" data-find="${esc(g.id)}" aria-label="Tìm ${esc(g.title)}" title="Tìm">${icon('search')}</button>`
          : `<button type="button" class="favorite-btn" data-track="${esc(g.id)}" aria-label="Theo dõi ${esc(g.title)}" title="Theo dõi">${icon('plus')}</button>`}
  </div>`;
}

// value is what a column sorts by; a column without one does not sort.
const DEVELOPER_COLUMNS = [
  { id: 'title', label: t('game'), cls: 'col-game', dir: 'asc', value: g => g.title?.toLowerCase(), cell: developerGameCell },
  { id: 'genre', label: t('genre'), dir: 'asc', value: g => g.genre?.toLowerCase(), cell: g => (g.genre ? esc(g.genre) : NIL) },
  { id: 'released', label: t('released'), dir: 'desc', value: g => g.released, cell: g => dateCell(g.released) },
  { id: 'revenue_total', label: t('revenueTotal'), cls: 'num', dir: 'desc', value: g => g.revenue_lifetime, cell: g => money(g.revenue_lifetime) },
  { id: 'downloads_total', label: t('downloadsTotal'), cls: 'num', dir: 'desc', value: g => g.installs, cell: g => compact(g.installs) },
  // Measured on Google Play only, so an App Store publisher has no such column.
  { id: 'daily', label: t('downloadsDay'), cls: 'num', store: 'gp', dir: 'desc', value: g => g.downloads_daily || null, cell: g => compact(g.downloads_daily || null) },
  { id: 'revenue', label: t('revenueMonth'), cls: 'num', field: 'revenue', dir: 'desc', value: g => g.revenue_month, cell: g => money(g.revenue_month) },
  { id: 'downloads', label: t('downloadsMonth'), cls: 'num', field: 'downloads', dir: 'desc', value: g => g.downloads_month, cell: g => compact(g.downloads_month || null) },
  { id: 'trend', label: t('trend'), head: trendHead, cell: g => trendCell(g.monthly) },
];

// A game's similar list keeps fewer columns, to fit the detail panel (user, 04/10/2026).
const SIMILAR_COLUMNS = ['title', 'genre', 'released', 'daily', 'revenue', 'downloads'];

const developerColumns = (store, find) => DEVELOPER_COLUMNS.filter(c => (!c.store || c.store === store) && (!find || SIMILAR_COLUMNS.includes(c.id)));

function developerHead(sort, store, find = false) {
  return developerColumns(store, find).map(c => {
    const cls = c.cls ? ` class="${c.cls}"` : '';
    if (!c.value) return `<th scope="col"${cls}>${c.head ? c.head() : `<span>${esc(c.label)}</span>`}</th>`;
    const active = c.id === sort.id;
    const ariaSort = active ? ` aria-sort="${sort.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    const arrow = active ? icon(sort.dir === 'asc' ? 'up' : 'down') : icon('sort');
    return `<th scope="col"${cls}${ariaSort}><button type="button" class="sort-btn" data-dev-sort="${c.id}">${esc(c.label)}${arrow}</button></th>`;
  }).join('');
}

// Games without the value go last whichever way the column is sorted; ties keep the server's order.
function sortedGames(games, sort) {
  const { value } = DEVELOPER_COLUMNS.find(c => c.id === sort.id);
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...games].sort((x, y) => {
    const a = value(x);
    const b = value(y);
    if (a == null || b == null) return (a == null) - (b == null);
    return a < b ? -sign : a > b ? sign : 0;
  });
}

// `order` (game ids) keeps the rows where they are, whatever the figures now say.
function developerRows(games, store, sort, find = false, order = null) {
  const sorted = order ? [...games].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)) : sortedGames(games, sort);
  return sorted.map(g => {
    const cells = developerColumns(store, find).map(c => `<td class="${c.cls ?? ''}"${c.field ? ` data-field="${c.field}"` : ''}>${c.cell(g, store, find)}</td>`).join('');
    return `<tr${g.tracked ? ` data-href="#app=${store}:${encodeURIComponent(g.id)}"` : ''}>${cells}</tr>`;
  }).join('');
}

// Sorted on the page: the publisher's whole list is already here, as is a game's similar list (state on its panel).
function sortDeveloper(btn) {
  const id = btn.dataset.devSort;
  const table = btn.closest('table');
  const state = table.classList.contains('similar-table') ? panels.get(btn.closest('[data-app]')?.dataset.app)?.similar : publisher;
  if (!state) return;
  const { sort } = state;
  state.sort = sort.id === id
    ? { id, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
    : { id, dir: DEVELOPER_COLUMNS.find(c => c.id === id).dir };
  state.order = null;
  table.tHead.rows[0].innerHTML = developerHead(state.sort, state.store, state.find);
  table.tBodies[0].innerHTML = developerRows(state.games, state.store, state.sort, state.find);
  table.querySelector(`[data-dev-sort="${id}"]`).focus();
}

// ---------- extra data fetched on demand, per store ----------

const ENRICH = {
  gp: {
    title: 'Game tương tự trên Google Play',
    hint: 'Google Play gợi ý các game tương tự ngay trên trang của game.',
    action: 'Lấy game tương tự',
  },
  ios: {
    title: 'Dữ liệu từ trang App Store',
    hint: 'Trang App Store công khai có danh sách mua trong app bán chạy kèm giá, hạng trong thể loại, sự kiện trong game và game tương tự.',
    action: 'Lấy từ trang App Store',
  },
};

// Icon + name cards linking out to the store.
function cardGrid(items) {
  const cards = items.filter(i => i.href && i.title).map(i => `
    <a href="${esc(i.href)}" target="_blank" rel="noopener noreferrer" title="${esc(i.title)}">
      ${i.icon ? `<img class="link-icon" src="${esc(iconUrl(i.icon, 72))}" alt="" width="28" height="28" loading="lazy" decoding="async">` : ''}
      <span class="link-text">${esc(i.title)}</span>${icon('external')}</a>`).join('');
  return `<div class="links-grid">${cards}</div>`;
}

// The store's similar games in the publisher's table, fewer columns, sorted on the page like it. A game the database
// lacks gets, on the home machine, a button that searches it the way the header box does (the paid search spends credits).
function similarTable(entry, games) {
  const { store } = entry.app;
  entry.similar = { games, store, sort: { id: 'revenue', dir: 'desc' }, find: true };
  return `<div class="table-wrap"><table class="data-table dev-table similar-table" aria-label="Game tương tự">
      <thead><tr>${developerHead(entry.similar.sort, store, true)}</tr></thead>
      <tbody>${developerRows(games, store, entry.similar.sort, true)}</tbody>
    </table></div>`;
}

function renderEnrich(entry, data) {
  const { app } = entry;
  const slot = panelEl(appKey(app))?.querySelector('.enrich-slot');
  if (!slot) return;
  const def = ENRICH[app.store];
  if (!data) {
    slot.innerHTML = `<div class="section-actions">
      <p class="hint">${esc(def.hint)}</p>
      <button type="button" class="btn btn-secondary" data-action="enrich">${esc(def.action)}</button></div>`;
    return;
  }
  const head = `<div class="section-actions">
      <span class="hint">Lấy lúc ${esc((data.fetchedAt ?? '').slice(0, 16).replace('T', ' '))}${data.size ? ` · ${esc(data.size)}` : ''}</span>
      <button type="button" class="btn btn-ghost" data-action="enrich">Tải lại</button></div>`;

  if (app.store === 'gp') {
    slot.innerHTML = head + (data.similar?.length
      ? similarTable(entry, data.similar)
      : '<p class="hint">Google Play không gợi ý game tương tự cho game này.</p>');
    return;
  }

  const iap = data.iap?.length
    ? `<div class="subsection"><h4>Mua trong app bán chạy</h4><div class="panel"><table class="mini-table"><tbody>
        ${data.iap.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${esc(p.price ?? '')}</td></tr>`).join('')}</tbody></table></div></div>`
    : '';
  const charts = data.charts?.length
    ? `<div class="subsection"><h4>Hạng hiển thị trên trang</h4><div class="detail-badges">${data.charts.map(c =>
      `<span class="badge badge-neutral">#${c.rank} ${esc(c.genre ?? '')}${c.chart ? ` · ${esc(c.chart)}` : ''}</span>`).join('')}</div></div>`
    : '';
  const events = data.events?.length
    ? `<div class="subsection"><h4>Sự kiện trong game</h4><ul class="event-list panel">${data.events.map(e =>
      `<li><strong>${esc(e.title)}</strong>${e.subtitle ? `<span>${esc(e.subtitle)}</span>` : ''}<span class="muted">${esc((e.start ?? '').slice(0, 10))} → ${esc((e.end ?? '').slice(0, 10))}</span></li>`).join('')}</ul></div>`
    : '';
  const appLinks = (list, title) => (list?.length
    ? `<div class="subsection"><h4>${title}</h4>${cardGrid(list.map(i => ({
      href: `https://apps.apple.com/${encodeURIComponent(app.country)}/app/id${encodeURIComponent(i.id)}`,
      title: i.title,
      icon: i.icon,
    })))}</div>`
    : '');
  const similar = data.similar?.length
    ? `<div class="subsection"><h4>Game tương tự</h4>${similarTable(entry, data.similar)}</div>`
    : '';
  slot.innerHTML = `${head}${iap}${charts}${events}${similar}${appLinks(data.moreByDeveloper, 'Cùng nhà phát triển')}
    ${!iap && !charts && !events ? '<p class="hint">Trang không có thêm dữ liệu cho game này.</p>' : ''}`;
}

// ---------- the paid source ----------

// Comes with the game itself, already in the database from the sync, so unlike the Sensor Tower and AppMagic blocks
// there is nothing to fetch here and nothing to wait for.
const usd = n => `$${compact(n)}`;

// data-field drives the colour: the stylesheet paints 'revenue' and 'downloads' the same way it does for
// Sensor Tower and AppMagic. Totals carry no field, so they stay the default colour.
function spyKpi(label, value, format, field) {
  return `<div class="kpi"${field ? ` data-field="${field}"` : ''}><div class="kpi-label">${esc(label)}</div>
    <div class="kpi-value">${format(value)}</div></div>`;
}

// ---------- paid: 12 months of revenue and downloads ----------

// One chart on two y-scales: revenue reads off the left axis, downloads off the right. The two lines are drawn
// in different scales, so where they cross means nothing; the axis a line belongs to is said only by colour, which
// its own ticks carry, and by the hover tooltip naming both values.
const CHART = { height: 200, top: 16, bottom: 26, left: 56, right: 56 };
const SERIES = [
  { field: 'revenue', label: t('revenue'), format: n => `$${compact(n)}` },
  { field: 'downloads', label: t('downloads'), format: compact },
];
const monthLabel = m => `${m.slice(5)}/${m.slice(2, 4)}`;
// Daily installs (Google Play only) on a third scale, its ticks under the downloads ones in its own colour.
const daysIn = m => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

// A day sits inside its month's column, so the monthly dots, drawn mid-column, fall mid-month.
const dayX = (months, step, date) =>
  CHART.left + step * (months.indexOf(date.slice(0, 7)) + (Number(date.slice(8)) - 0.5) / daysIn(date.slice(0, 7)));

function monthlyChart(months, values, width, days) {
  const { height, top, bottom, left, right } = CHART;
  const step = (width - left - right) / months.length;
  const x = i => (left + step * (i + 0.5)).toFixed(1);
  const max = Object.fromEntries(SERIES.map(s => [s.field, niceMax(Math.max(0, ...values[s.field].filter(v => v != null)))]));
  max.daily = niceMax(Math.max(0, ...days.values()));
  const y = (field, v) => (top + (height - top - bottom) * (1 - v / max[field])).toFixed(1);
  const [revenue, downloads] = SERIES;
  // A series with no figure has no scale to read: only the daily line's ticks stay.
  const shown = Object.fromEntries(SERIES.map(s => [s.field, values[s.field].some(v => v != null)]));

  // Both scales share their gridlines: a tick is the same fraction of whichever axis it is read off.
  const axes = [0, 0.5, 1].map(t => {
    const row = y(revenue.field, max[revenue.field] * t);
    return `<line class="chart-grid" x1="${left}" x2="${width - right}" y1="${row}" y2="${row}"/>
      ${shown[revenue.field] ? `<text class="chart-tick" data-field="${revenue.field}" x="${left - 6}" y="${row}" text-anchor="end" dominant-baseline="middle">${revenue.format(max[revenue.field] * t)}</text>` : ''}
      ${shown[downloads.field] ? `<text class="chart-tick" data-field="${downloads.field}" x="${width - right + 6}" y="${row}" text-anchor="start" dominant-baseline="middle">${downloads.format(max[downloads.field] * t)}</text>` : ''}
      ${days.size && t ? `<text class="chart-tick" data-field="daily" x="${width - right + 6}" y="${Number(row) + 12}" text-anchor="start" dominant-baseline="middle">${compact(max.daily * t)}</text>` : ''}`;
  }).join('');
  // Two y-axes leave the columns narrower than before, so labels are thinned to whatever keeps a month's
  // worth of text (about 34px) from running into the next one.
  const every = Math.max(1, Math.ceil(34 / step));
  const labels = months.map((m, i) => (i % every ? '' : `<text class="chart-tick" x="${x(i)}" y="${height - 6}" text-anchor="middle">${monthLabel(m)}</text>`)).join('');

  const lines = SERIES.map(({ field }) => {
    const series = values[field];
    let path = '';
    series.forEach((v, i) => {
      if (v != null) path += `${i > 0 && series[i - 1] != null ? 'L' : 'M'}${x(i)},${y(field, v)}`;
    });
    const dots = series.map((v, i) => (v == null ? '' : `<circle class="chart-dot" data-i="${i}" cx="${x(i)}" cy="${y(field, v)}" r="4"/>`)).join('');
    return `<g data-field="${field}"><path class="chart-line" d="${path}"/>${dots}</g>`;
  }).join('');
  const dailyPath = [...days].map(([date, v], i) => `${i ? 'L' : 'M'}${dayX(months, step, date).toFixed(1)},${y('daily', v)}`).join('');
  const daily = days.size
    ? `<g data-field="daily"><path class="chart-line" d="${dailyPath}"/><circle class="chart-dot chart-day" r="4" visibility="hidden"/></g>`
    : '';

  return `<svg class="monthly-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Doanh thu và lượt tải 12 tháng gần nhất">
      ${axes}${labels}
      <line class="chart-cross" x1="0" x2="0" y1="${top}" y2="${height - bottom}" visibility="hidden"/>
      ${daily}${lines}
    </svg>`;
}

function renderSpyMonthly(entry, data) {
  const panel = panelEl(appKey(entry.app));
  const slot = panel?.querySelector('.spy-monthly');
  if (!slot) return;
  panel.querySelector('[data-action="spy-daily"]')?.remove();
  // No key configured: nothing to buy, so no button either.
  if (!data || data.available === false) {
    slot.innerHTML = '';
    return;
  }
  // Buying a chart is left to the owner and the admins: for a visitor a game without one shows nothing here.
  const buyMonthly = isAdmin
    ? `<div class="section-actions">
      <p class="hint">Doanh thu và lượt tải 12 tháng gần nhất.</p>
      <button type="button" class="btn btn-secondary" data-action="spy-monthly">Xem biểu đồ</button></div>`
    : '';
  // A game never asked for its monthly history still draws its daily line alone (coincash GP, 14/10/2026).
  if (!data.months && !data.daily?.length) {
    slot.innerHTML = buyMonthly;
    return;
  }
  // The daily line runs on into the months after the last full one, to its latest day, so it ends on the figure the
  // Lượt tải ngày box shows (13/10/2026); the monthly lines have nothing there.
  const fullMonths = monthAxis(data.fetchedAt ?? Date.now());
  const months = [...fullMonths, ...new Set((data.daily ?? []).map(d => d.date.slice(0, 7)).filter(m => m > fullMonths.at(-1)))];
  const byMonth = new Map((data.months ?? []).map(m => [m.month, m]));
  const values = Object.fromEntries(SERIES.map(s => [s.field, months.map(m => byMonth.get(m)?.[s.field] ?? null)]));
  const days = new Map((data.daily ?? []).filter(d => months.includes(d.date.slice(0, 7))).map(d => [d.date, d.ipd]));
  // A game with daily installs and no monthly figure yet (Golazo GP, 14/10/2026) still gets the daily line.
  if (!days.size && !SERIES.some(s => values[s.field].some(v => v != null))) {
    const fetched = data.fetchedAt ? `Lấy lúc ${esc(data.fetchedAt.slice(0, 16).replace('T', ' '))}` : '';
    slot.innerHTML = isAdmin ? (data.months ? `<p class="hint">Không có số liệu theo tháng cho game này. ${fetched}.</p>` : buyMonthly) : '';
    return;
  }

  const width = Math.max(slot.clientWidth || slot.parentElement?.clientWidth || 520, 280);
  // A Google Play game the sync does not cover (under its daily, revenue and downloads floors) gets its line bought by
  // hand, from a chart button in the Lượt tải ngày box, the overview's last (13/10/2026).
  if (entry.app.store === 'gp' && !days.size && isAdmin) {
    const label = `Thêm đồ thị ${t('downloadsDay')}`;
    panel.querySelector('.kpis.is-overview > .kpi:last-child')?.insertAdjacentHTML('beforeend',
      `<button type="button" class="icon-btn kpi-action" data-action="spy-daily" title="${esc(label)}" aria-label="${esc(label)}">${icon('chartAdd')}</button>`);
  }
  slot.innerHTML = `<h3>Doanh thu và lượt tải 12 tháng</h3>
    <div class="monthly-chart">
      ${monthlyChart(months, values, width, days)}
      <div class="chart-tip" hidden></div>
    </div>
    <ul class="chart-legend" aria-label="Chú thích màu biểu đồ">${[
    ...SERIES.filter(s => values[s.field].some(v => v != null)).map(s => ({ field: s.field, label: s.label, axis: s.field === 'revenue' ? 'trục trái' : 'trục phải' })),
    ...(days.size ? [{ field: 'daily', label: t('downloadsDay'), axis: 'trục phải, theo ngày' }] : []),
  ].map(l => `<li data-field="${l.field}"><i></i>${esc(l.label)}<small>${esc(l.axis)}</small></li>`).join('')}</ul>${data.months ? '' : buyMonthly}`;

  const chart = slot.querySelector('.monthly-chart');
  const tip = chart.querySelector('.chart-tip');
  const step = (width - CHART.left - CHART.right) / months.length;
  const dailyMax = niceMax(Math.max(0, ...days.values()));
  const hide = () => {
    tip.hidden = true;
    for (const line of chart.querySelectorAll('.chart-cross')) line.setAttribute('visibility', 'hidden');
    for (const dot of chart.querySelectorAll('.chart-dot.is-active')) dot.classList.remove('is-active');
    chart.querySelector('.chart-day')?.setAttribute('visibility', 'hidden');
  };
  chart.addEventListener('pointerleave', hide);
  chart.addEventListener('pointermove', e => {
    const i = Math.floor((e.clientX - chart.getBoundingClientRect().left - CHART.left) / step);
    if (i < 0 || i >= months.length) return hide();
    const cx = CHART.left + step * (i + 0.5);
    for (const line of chart.querySelectorAll('.chart-cross')) {
      line.setAttribute('x1', cx);
      line.setAttribute('x2', cx);
      line.setAttribute('visibility', 'visible');
    }
    for (const dot of chart.querySelectorAll('.chart-dot[data-i]')) dot.classList.toggle('is-active', Number(dot.dataset.i) === i);
    // The day under the pointer, for the daily line.
    const px = e.clientX - chart.getBoundingClientRect().left;
    const day = Math.min(daysIn(months[i]), Math.floor((px - CHART.left - step * i) / step * daysIn(months[i])) + 1);
    const date = `${months[i]}-${String(day).padStart(2, '0')}`;
    const ipd = days.get(date);
    const dayDot = chart.querySelector('.chart-day');
    if (dayDot && ipd != null) {
      const { height, top, bottom } = CHART;
      dayDot.setAttribute('cx', dayX(months, step, date).toFixed(1));
      dayDot.setAttribute('cy', (top + (height - top - bottom) * (1 - ipd / dailyMax)).toFixed(1));
    }
    dayDot?.setAttribute('visibility', ipd == null ? 'hidden' : 'visible');
    tip.innerHTML = `<strong>${monthLabel(months[i])}</strong>${(i < fullMonths.length ? SERIES : []).map(s => {
      const v = values[s.field][i];
      return `<span data-field="${s.field}">${esc(s.label)}: ${v == null ? 'không có' : `${s.field === 'revenue' ? '$' : ''}${full(v)}`}</span>`;
    }).join('')}${days.size ? `<span data-field="daily">${esc(t('downloadsDay'))} ${date.slice(8)}/${date.slice(5, 7)}: ${ipd == null ? 'không có' : full(ipd)}</span>` : ''}`;
    tip.hidden = false;
    // Kept inside the chart: flipped to the left of the crosshair past the middle.
    tip.style.left = cx < width / 2 ? `${cx + 12}px` : '';
    tip.style.right = cx < width / 2 ? '' : `${width - cx + 12}px`;
  });
}

// True once the paid source has real figures for this game: the paid numbers then stand in for the free estimates.
const hasSpy = spy => spy != null && [spy.revenue_month, spy.downloads_month, spy.revenue_lifetime, spy.downloads_daily,
  spy.downloads_exact, spy.downloads_lifetime].some(v => v != null);

// The App Store gives the exact size in bytes, Google Play none at all, so the paid megabytes stand in there.
const sizeText = (bytes, mb) => {
  const value = bytes != null ? bytes / 1_048_576 : mb;
  return value == null ? NIL : esc(`${Math.round(value)} MB`);
};

// The networks the paid source caught the game's ads on: its `network` field, and the network and capture day in its
// creatives' file paths (/v4/android/Unity/<id>/2026/2/11/…), which name up to four networks (06/10/2026). Each is a
// network seen, not a share of the spend.
const NETWORK_NAMES = {
  admob: 'AdMob', applovin: 'AppLovin', unity: 'Unity Ads', ironsource: 'ironSource', youtube: 'YouTube', tiktok: 'TikTok', bytedance: 'ByteDance',
  molocoads: 'Moloco', inmobi: 'InMobi', adcolony: 'AdColony', mopub: 'MoPub', yandexad: 'Yandex', taurusx: 'TaurusX', revx: 'RevX', stackadapt: 'StackAdapt',
  facebook: 'Meta', facebooknative: 'Meta', instagram: 'Meta', instagramnative: 'Meta', audience_network: 'Meta', messenger: 'Meta',
};
function spyNetworks(ads) {
  const name = raw => NETWORK_NAMES[raw.toLowerCase()] ?? raw[0].toUpperCase() + raw.slice(1).toLowerCase();
  const seen = new Map();
  for (const m of JSON.stringify(ads).matchAll(/\/v4\/(?:android|ios)\/([^/]+)\/[^/]+\/(\d{4})\/(\d{1,2})\/(\d{1,2})\//g)) {
    const day = `${m[2]}-${m[3].padStart(2, '0')}-${m[4].padStart(2, '0')}`;
    const key = name(m[1]);
    if (!(seen.get(key) >= day)) seen.set(key, day);
  }
  for (const raw of [ads?.network ?? []].flat()) if (raw && !seen.has(name(raw))) seen.set(name(raw), null);
  return [...seen].sort((a, b) => (b[1] ?? '').localeCompare(a[1] ?? '')).map(([network, day]) => ({ network, day }));
}

// The one advertising creative of each kind the paid source holds, at no extra credit since it comes with the sync's
// query. A game it has seen no advertising for has no section at all.
function adsSection(spy) {
  const ads = spy?.ads;
  const video = safeUrl(ads?.video?.url);
  const image = safeUrl(ads?.image?.url);
  if (!video && !image) return '';
  const poster = safeUrl(ads?.video?.preview);
  const networks = spyNetworks(ads).map(n => esc(n.day ? `${n.network} (${n.day})` : n.network)).join(' · ');
  return `<section class="section"><h3>Quảng cáo đang chạy</h3>
    <div class="panel ads">
      <div class="ad-row">
        ${video ? `<video class="ad" controls preload="none"${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(video)}"></video>` : ''}
        ${image ? `<a class="ad" href="${esc(image)}" target="_blank" rel="noopener noreferrer"><img src="${esc(image)}" alt="" loading="lazy"></a>` : ''}
      </div>
      ${networks ? `<p class="ad-network" title="Mạng AppstoreSpy bắt gặp quảng cáo (ngày bắt gặp gần nhất)">${networks}</p>` : ''}
    </div></section>`;
}

// The game's ads in Meta's Ad Library (src/sources/metaads.js), filled once the server answers (~20 s the first time);
// the section goes when no page runs them.
const metaAdsSection = owner => `<section class="section meta-ads" data-owner="${esc(owner)}"><h3>Quảng cáo trên Meta</h3><div class="panel"><table class="kv-table"><tbody>
  <tr><td><span class="skeleton" style="width:60%"></span></td></tr></tbody></table></div></section>`;
const AGE_RANGES = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
// The logos of the stores an ad section is about, after its heading.
const sectionStores = stores => `<span class="section-stores">${stores.map(s => `<img src="${STORE_LOGO[s]}" alt="${esc(STORE_NAME[s])}" title="${esc(STORE_NAME[s])}" width="16" height="16">`).join('')}</span>`;

// The EU reach by age range as bars, drawn like the rating ones, the biggest range full width.
function ageBars(eu) {
  const most = Math.max(...AGE_RANGES.map(r => eu.ages[r] ?? 0));
  return `<div class="rating-bars age-bars">${AGE_RANGES.map(r => {
    const n = eu.ages[r] ?? 0;
    return `<div class="rating-bar"><span>${r.replace('-', '–')}</span>
      <span class="bar"><span style="width:${n ? `max(3px, ${(n / most) * 100}%)` : '0'}"></span></span><span class="num">${Math.round((n / eu.reach) * 100)}%</span></div>`;
  }).join('')}</div>`;
}

// A game's ad section, by the listing it was drawn for: Meta's may have moved to the other store's panel.
const adSection = (entry, kind) => body.querySelector(`.${kind}[data-owner="${CSS.escape(appKey(entry.app))}"]`);

function renderMetaAds(entry, data) {
  const section = adSection(entry, 'meta-ads');
  if (!section) return;
  if (!data?.found) return section.remove();
  // A paired game whose Meta ads promote its App Store listing more shows them in that panel, under its App Store ads.
  const ios = body.querySelector('.detail-panels.is-pair') && data.stores?.ios > data.stores?.gp
    && [...panels.values()].find(p => p.app.store === 'ios');
  if (ios) panelEl(appKey(ios.app))?.querySelector('.info-section')?.before(section);
  const { audience, targeting, ads = [] } = data;
  // The stores its ads promote, Google Play first; both while an old answer has not counted them.
  const promoted = data.stores ? ['gp', 'ios'].filter(s => data.stores[s] > 0) : ['gp', 'ios'];
  section.querySelector('h3').insertAdjacentHTML('beforeend', sectionStores(promoted));
  const share = n => `${Math.round((n / audience.reach) * 100)}%`;
  const library = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${encodeURIComponent(data.page.id)}`;
  // A page that advertises several games: how many of its first results are this one's.
  const shared = data.mine < data.sample * 0.8;
  const rows = [
    ['Page', `<a href="${esc(library)}" target="_blank" rel="noopener noreferrer">${esc(data.page.name)}</a>`],
    ['Đang chạy', `${full(data.active)} quảng cáo${shared ? ` của page · ${data.mine}/${data.sample} quảng cáo đầu là game này` : ''}`],
    // Each Meta ad promotes one store's listing; counted on the first results only.
    data.stores && Object.keys(data.stores).length > 1 && ['Theo store',
      `${Object.entries(data.stores).map(([store, n]) => `${esc(STORE_NAME[store])} ${n}`).join(' · ')} (trong ${data.mine} quảng cáo đầu)`],
    data.platforms.length && ['Nền tảng', esc(data.platforms.join(', '))],
    data.inEu === false && ['Người xem', 'Không chạy ở EU + Anh'],
    audience && ['Người xem ở EU + Anh', `${compact(audience.reach)} lượt tiếp cận (${audience.ads} quảng cáo) · Nam ${share(audience.male)} · Nữ ${share(audience.female)}`],
    audience && ['Tuổi', ageBars(audience)],
    // Where those ads reached people; an answer kept before the reach was counted by country names the countries the
    // advertiser chose instead, until it is looked up again.
    audience?.byCountry ? ['Nước', countryBars(Object.entries(audience.byCountry).sort((a, b) => b[1] - a[1]).map(([code, n]) => ({ code, n })), compact)]
      : targeting?.countries.length && ['Nhắm nước', `${targeting.countries.length} nước: ${esc(targeting.countries.join(', '))}`],
    targeting?.payers.length && ['Người trả tiền', esc(targeting.payers.join(', '))],
  ].filter(Boolean);
  section.querySelector('tbody').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${v}</td></tr>`).join('');
  // The ads the audience is added up from, each opening its page in the library.
  if (ads.length) section.insertAdjacentHTML('beforeend', `<div class="meta-ad-list">${ads.map(metaAdCard).join('')}</div>`);
}

function metaAdCard(ad) {
  const image = safeUrl(ad.image);
  return `<a class="meta-ad" href="https://www.facebook.com/ads/library/?id=${encodeURIComponent(ad.id)}" target="_blank" rel="noopener noreferrer">
    <span class="meta-ad-image">${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}</span>
    <span class="meta-ad-meta" title="Ngày bắt đầu · lượt tiếp cận ở EU + Anh · số phiên bản">${[ad.start && esc(ad.start), ad.reach && compact(ad.reach), ad.variants > 1 && `${ad.variants} bản`].filter(Boolean).join(' · ')}</span>
    ${ad.text ? `<span class="meta-ad-text">${esc(ad.text)}</span>` : ''}</a>`;
}

// The game's App Store ads in Apple's Ad Repository (src/sources/appleads.js): the EU's last 90 days, where its ads
// are, not how many people saw them. Placement and format shares come from the ads read, each country's newest and
// oldest page, when there are more.
const appleAdsSection = owner => `<section class="section apple-ads" data-owner="${esc(owner)}"><h3>Quảng cáo trên App Store${sectionStores(['ios'])}</h3><div class="panel"><table class="kv-table"><tbody>
  <tr><td><span class="skeleton" style="width:60%"></span></td></tr></tbody></table></div></section>`;
const APPLE_PLACEMENTS = { 'Search results': 'Kết quả tìm kiếm', 'Search tab': 'Tab Tìm kiếm', 'Today tab': 'Tab Today', 'Product page': 'Trang sản phẩm' };

function renderAppleAds(entry, data) {
  const section = adSection(entry, 'apple-ads');
  if (!section) return;
  if (!data?.found) return section.remove();
  const shares = list => list.map(p => `${esc(APPLE_PLACEMENTS[p.name] ?? p.name)} ${Math.round((p.n / data.sampled) * 100)}%`).join(' · ');
  const rows = [
    ['Quảng cáo ở EU', `${full(data.total)} quảng cáo trong 90 ngày${data.window?.to ? ` (đến ${esc(data.window.to)})` : ''}`],
    data.first && ['Chạy từ', `${esc(data.first)}${data.last ? ` đến ${esc(data.last)}` : ''}`],
    ['Nước', countryBars(data.countries)],
    data.formats.length && ['Định dạng', shares(data.formats)],
  ].filter(Boolean);
  section.querySelector('tbody').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${v}</td></tr>`).join('');
  entry.appleAdsShown = data.ads ?? [];
  if (data.ads?.length) section.insertAdjacentHTML('beforeend', `<div class="meta-ad-list">${data.ads.map(appleAdCard).join('')}</div>`);
}

// The countries' counts as bars with their flags and share of the total, the biggest full width; past the eighth, one
// line for the rest that opens their bars (07/10/2026).
const SHOWN_COUNTRIES = 8;
function countryBars(countries, format = full) {
  const total = countries.reduce((sum, c) => sum + c.n, 0);
  const most = Math.max(...countries.map(c => c.n));
  const pct = n => (n && n / total < 0.005 ? '<1%' : `${Math.round((n / total) * 100)}%`);
  const bar = c => {
    const name = esc(COUNTRY_NAMES[c.code.toLowerCase()] ?? regionNames.of(c.code));
    return `<div class="rating-bar"><span class="country-bar-name" title="${name}"><img class="flag" src="${esc(flagUrl(c.code))}" alt="" width="20" height="15" loading="lazy">${name}</span>
      <span class="bar"><span style="width:${c.n ? `max(3px, ${(c.n / most) * 100}%)` : '0'}"></span></span><span class="num">${format(c.n)} <span class="pct">${pct(c.n)}</span></span></div>`;
  };
  const others = countries.slice(SHOWN_COUNTRIES);
  const rest = others.reduce((sum, c) => sum + c.n, 0);
  const label = `${others.length} nước khác: ${format(rest)} · ${pct(rest)}`;
  return `<div class="rating-bars country-bars">${countries.slice(0, SHOWN_COUNTRIES).map(bar).join('')}${others.length
    ? `<div class="country-bars-more" hidden>${others.map(bar).join('')}</div>
      <button type="button" class="country-bars-rest" aria-expanded="false" data-label="${esc(label)}">${esc(label)}</button>` : ''}</div>`;
}

function appleAdCard(ad, i) {
  const image = safeUrl(ad.image);
  return `<button type="button" class="meta-ad" data-apple-ad="${i}" aria-label="${ad.video ? 'Xem video quảng cáo' : 'Phóng to quảng cáo'}">
    <span class="meta-ad-image">${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}${ad.video ? `<span class="shot-play ad-play">${icon('play')}</span>` : ''}</span>
    <span class="meta-ad-meta" title="Lần hiển thị đầu – cuối">${[ad.first, ad.last].filter(Boolean).map(esc).join(' – ')}</span>
    <span class="meta-ad-text">${esc([APPLE_PLACEMENTS[ad.placement] ?? ad.placement, ad.countries.join(', ')].filter(Boolean).join(' · '))}</span></button>`;
}

// ---------- detail body ----------

// A date's age in brackets after it drops "trước": "2026-07-23 (3 tháng)" (the user's call, 13/10/2026).
const ageInBrackets = day => relativeAge(day).replace(/ trước$/, '');


function render({ app: a, sibling, spy, admob, apk, publisherCountry }, { primary, dual, adsSplit }) {
  const d = a.detail ?? {};
  const isGp = a.store === 'gp';
  const paid = hasSpy(spy);
  const storeUrl = safeUrl(a.url);

  // The title opens the game on its store. With both stores on screen there is nothing to switch to.
  const title = storeUrl
    ? `<a href="${esc(storeUrl)}" target="_blank" rel="noopener noreferrer" title="Mở trên ${STORE_NAME[a.store]}">${esc(a.title)}</a>`
    : esc(a.title);
  const switchLink = !dual && sibling
    ? `<div class="detail-links"><a href="#app=${sibling.store}:${encodeURIComponent(sibling.id)}">Xem bản ${STORE_NAME[sibling.store]}</a></div>`
    : '';

  // The overview has the same seven boxes for every game, a missing figure showing "—" (the user's call, 13/10/2026):
  // the release date tall on the left, then lifetime revenue, installs and top countries over the month's revenue,
  // downloads and daily installs.
  // The paid source counts installs exactly and covers the App Store too, so it replaces the rounded Google Play figure
  // whenever it has one.
  const spyTotal = paid ? spy.downloads_exact ?? spy.downloads_lifetime : null;
  const totalInstalls = spyTotal != null
    ? kpi(t('downloadsTotal'), full(spyTotal))
    : isGp && a.installs != null ? kpi(t('downloadsTotal'), full(a.installs), esc(a.installs_text ?? '')) : kpi(t('downloadsTotal'), NIL);
  const spyBox = (label, value, format, field) => (value == null ? kpi(label, NIL) : spyKpi(label, value, format, field));
  // The paid source's own date is when its listing first appeared (early access, pre-registration, a soft launch);
  // shown under the store's release date when a month or more earlier, for games up to two years old (the user's call,
  // 13/10/2026, labelled Ngày Beta).
  const firstSeen = spy?.released && a.released && daysSince(a.released) <= 730
    && Date.parse(a.released) - Date.parse(spy.released) >= 30 * 86_400_000 ? spy.released : null;
  const dated = (label, day) => `<div class="kpi-label">${esc(label)}</div>
    <div class="kpi-value kpi-dated">${esc(day)} <span class="kpi-age">(${esc(ageInBrackets(day))})</span></div>`;
  const released = a.released
    ? `<div class="kpi kpi-dates">${dated(t('released'), a.released)}${firstSeen ? dated('Ngày Beta', firstSeen) : ''}</div>`
    : `<div class="kpi kpi-dates"><div class="kpi-label">${esc(t('released'))}</div><div class="kpi-value">${NIL}</div></div>`;
  // A 0 from the paid source means it has no estimate (Fight Star GP, in grossing charts), so Sensor Tower's last
  // month stands in, from the same request as the top countries; for a game the paid source lacks too (the user's
  // call, 04/10/2026, so the Telegram card shows them).
  const monthBox = (label, value, format, field) => (value
    ? spyKpi(label, value, format, field)
    : estimateKpi('sensortower', field, label, true));
  const kpis = `<div class="kpis is-overview">${[
    released,
    spyBox(t('revenueTotal'), paid ? spy.revenue_lifetime : null, usd),
    totalInstalls,
    estimateKpi('sensortower', 'top_countries', t('topCountries')),
    monthBox(t('revenueMonth'), paid ? spy.revenue_month : null, usd, 'revenue'),
    monthBox(t('downloadsMonth'), paid ? spy.downloads_month : null, compact, 'downloads'),
    spyBox(t('downloadsDay'), paid ? spy.downloads_daily : null, compact, 'daily'),
  ].join('')}</div>`;

  const info = [
    ['Mã gói', `<span class="bundle-id">${esc(a.bundle_id ?? a.id)}</span>`],
    [t('developer'), esc(a.developer ?? '')],
    // The store's score, small (the 5-to-1 star breakdown was dropped 07/10/2026).
    a.score && ['Đánh giá', `<span class="rating-inline">${icon('star')}${esc(a.score.toFixed(1))}</span>${a.ratings != null ? ` · ${full(a.ratings)} lượt` : ''}`],
    // Read from the Google Play APK; shown only when it names an account.
    admob?.pubs.length && ['Tài khoản AdMob', `${admob.pubs.map(p => esc(p.owner ?? p.id)).join(', ')}`],
    admob?.peers.length && ['Store chung AdMob', admobPeerLinks(admob.peers)],
    // Read from the same APK; left out until it is read.
    apk && ['Mạng quảng cáo', apk.networks.length ? esc(apk.networks.join(', ')) : 'Không có'],
    // Filled once AppMagic answers.
    ['Chạy quảng cáo từ', '<span data-first-ad><span class="skeleton" style="width:40%"></span></span>'],
    apk?.engine && ['Engine', esc(apk.engine)],
    [t('version'), `${a.version ? esc(a.version) : NIL}${a.updated ? ` · cập nhật ${esc(a.updated)} (${esc(ageInBrackets(a.updated))})` : ''}`],
    ['Dung lượng', sizeText(d.sizeBytes, spy?.size)],
  ]
    .filter(Boolean)
    .map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${v}</td></tr>`)
    .join('');

  const notes = d.recentChanges || d.releaseNotes;
  const notesHtml = notes
    ? `<details class="panel section"><summary>Có gì mới</summary><p class="desc">${esc(notes)}</p></details>`
    : '';
  const descHtml = d.description
    ? `<details class="panel section"><summary>Mô tả</summary><p class="desc">${esc(d.description)}</p></details>`
    : '';

  return `
    <div class="detail-head">
      <img class="detail-icon" src="${esc(iconUrl(a.icon, 160))}" alt="" width="80" height="80">
      <div class="detail-main">
        <div class="detail-title-row">
          <img class="detail-store" src="${STORE_LOGO[a.store]}" alt="${STORE_NAME[a.store]}" title="${STORE_NAME[a.store]}" width="20" height="20">
          <h2 class="detail-title"${primary ? ' id="drawerTitle" tabindex="-1"' : ''}>${title}</h2>
          ${copyName(a.title)}
        </div>
        <p class="detail-dev">${a.developer ? `<a href="#dev=${a.store}:${encodeURIComponent(a.id)}" title="Xem các game của nhà phát hành">${esc(a.developer)}</a>${publisherFlag(publisherCountry)}` : ''}</p>
        ${admob?.peers.length ? `<p class="detail-linked" title="Các store có game trả tiền quảng cáo vào cùng tài khoản AdMob, đọc từ APK">Store chung AdMob: ${admobPeerLinks(admob.peers)}</p>` : ''}
        ${tagsRow(a)}
        ${switchLink}
      </div>
      <div class="detail-actions">${favoriteButton(a.store, a.id, 'detail-favorite', sibling ? [sibling] : [])}${domainLink(a.store, a.id)}${isOwner
        ? `<button type="button" class="icon-btn domain-link" data-refresh title="Lấy lại toàn bộ thông tin" aria-label="Lấy lại toàn bộ thông tin">${icon('refresh')}</button>
          <button type="button" class="icon-btn domain-link" data-delete title="Xoá khỏi database" aria-label="Xoá khỏi database">${icon('trash')}</button>` : ''}</div>
    </div>
    ${kpis}
    ${paid || a.monthly ? '<div class="spy-monthly"></div>' : ''}
    ${paid ? '' : `${estimateBlock('sensortower', a, false)}${estimateBlock('appmagic', a)}`}
    ${mediaSection(a)}
    ${adsSection(spy)}
    ${!adsSplit || a.store === 'ios' ? appleAdsSection(appKey(a)) : ''}
    ${!adsSplit || a.store === 'gp' ? metaAdsSection(appKey(a)) : ''}
    <section class="section info-section"><h3>Thông tin</h3><div class="panel"><table class="kv-table"><tbody>${info}</tbody></table></div></section>
    <section class="section"><h3>${esc(ENRICH[a.store].title)}</h3><div class="enrich-slot"></div></section>
    ${notesHtml}
    ${descHtml}`;
}
