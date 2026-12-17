import { $, api, compact, copyName, countryLabel, dateCell, daysSince, domainLink, esc, flagUrl, icon, iconUrl, initSlidingIndicators, isOwner, metric, money, NIL, onPageChange, pagerHtml, rerender, retryImage, STORE_LOGO, STORE_NAME, syncSlidingIndicators, toast, yesNo } from './ui.js';
import { initDrawer } from './drawer.js';
import { t } from './i18n.js';
import { rememberChart, trendCell, trendHead } from './trend.js';
import { initMultiSelect } from './multi-select.js';
import { initGameGenrePicker } from './game-genre-picker.js';
import { formatAmount, initRangeFilter } from './range-filter.js';
import { initDatePicker, readDay } from './date-picker.js';
import { initSync, openSyncDialog } from './sync-ui.js';
import { enableSpySearch, initFind } from './find-ui.js';
import { initCreditLog, initCredits, refreshCredits } from './credits.js';
import { initVisitors } from './visitors-ui.js';
import { initAdminTools } from './admin-ui.js';
import { initTelegram } from './telegram-ui.js';
import { accountsReady, favoriteButton, initAccount, onAccountChange, signedIn } from './account.js';
import { ageCell, APP_GROUPS, betaCell, bindSignalTable, GROUP_LABELS, renderSignals, rowHtml as signalRowHtml, SIGNAL_SORT_KEYS, signalTable, sortHead } from './signals-ui.js';
import { flashWave, openedWaves, renderLinked, renderWaves } from './insights-ui.js';
import { initPlaylists, renderPlaylists } from './playlists-ui.js';
import { initMinigames, loadMinigames, readMiniParams, resetMini } from './minigame-ui.js';

const PAGE_SIZE = 100;
// v3: saves column order as well as hidden columns, so older saves are not carried over.
const COLUMNS_KEY = 'sm.columns.v3';
const form = $('#filterForm');
const tableWrap = $('#tableWrap');
const tbody = $('#tbody');
const stateBox = $('#state');
const pager = $('#pager');
const signalQuery = $('#signalQuery');
const signalHideLocal = $('#signalHideLocal');

// The list opens on the paid source's monthly revenue: one worldwide figure per game, steadier than a chart rank that
// moves daily and differs by country. Games without a figure follow, in grossing order.
// thenBy: the columns that order the list after `sort`, each { key, dir }, added by Shift+click on a column (16/12/2026).
// Always replaced, never changed in place, so DEFAULT_SORT's array stays empty.
const DEFAULT_SORT = { sort: 'revenue', dir: 'desc', thenBy: [] };
const MAX_THEN_SORTS = 2;
const flipDir = dir => (dir === 'asc' ? 'desc' : 'asc');
// view: 'charts' is the ranking the sidebar filters, 'favorites' the signed-in person's saved games, 'shared' someone's
// saved games opened through their link, 'signals' the games the latest sync picked out (Nổi bật), narrowed to
// the groups in `signalTags` when there are any. `shared` is that list, { token, owner }, kept while it has a tab.
// `playlist` is the one of the saved games shown, null being the default one. `kind` is the header's Game | App switch:
// apps have their list and their saved ones, the other tabs being about games.
const state = { meta: null, kind: 'game', view: 'charts', shared: null, signalTags: new Set(), signalSort: null, signalDir: 'desc', ...DEFAULT_SORT, page: 1, playlist: null, reqId: 0, loadedOnce: false, hidden: new Set(), order: [], rows: [] };
const appsShown = () => state.kind === 'app';
// The WeChat | Douyin section (26/09/2026): mini games, ranks alone, drawn by minigame-ui.js in place of the tabs.
// Opened by the store switch's WeChat logo since 27/09/2026, with Game still picked; `kind=mini` in the URL.
const miniShown = () => state.kind === 'mini';
const steamShown = () => state.kind === 'steam';
const webShown = () => state.kind === 'web';
const consoleShown = () => state.kind === 'console';
const trendsShown = () => state.kind === 'trends';
// Dedicated multi-platform sections drawn in place of the mobile store tabs.
const SECTION_KINDS = new Set(['mini', 'steam', 'web', 'console', 'trends']);
const sectionShown = () => SECTION_KINDS.has(state.kind);
let steamModule = null;
const steamUi = () => (steamModule ??= import('./steam-ui.js').then(m => {
  m.initSteam(() => scheduleLoad({ delay: 0 }));
  return m;
}));
let webModule = null;
const webUi = () => (webModule ??= import('./webgames-ui.js').then(m => {
  m.initWebGames(() => scheduleLoad({ delay: 0 }));
  return m;
}));
let consoleModule = null;
const consoleUi = () => (consoleModule ??= import('./console-ui.js').then(m => {
  m.initConsole(() => scheduleLoad({ delay: 0 }));
  return m;
}));
let trendsModule = null;
const trendsUi = () => (trendsModule ??= import('./trends-ui.js').then(m => {
  m.initTrends(() => scheduleLoad({ delay: 0 }));
  return m;
}));
// URL choices for lazy-loaded sections, handed over once their modules load.
let steamParams = null;
let webParams = null;
let consoleParams = null;
let trendsParams = null;
// What the list counts, in its titles and empty states.
const noun = () => (appsShown() ? 'app' : 'game');
// How each kind's lists pick their games: CATALOGUE_FLOORS in src/sync.js, SIGNALS in src/signals.js.
const BASKET = {
  game: {
    charts: 'Game có doanh thu tháng ≥ $5K hoặc lượt tải tháng ≥ 10K',
    signals: 'Game ra mắt ≤ 12 tháng. Game IAP xét doanh thu tháng ≥ $30K. Game IAA xét lượt tải tháng ≥ 500K.',
    linked: 'Các store dùng chung tài khoản AdMob.',
  },
  app: {
    charts: 'App có doanh thu tháng ≥ $1K hoặc lượt tải tháng ≥ 10K',
    signals: 'App ra mắt ≤ 12 tháng. App IAP xét doanh thu tháng ≥ $20K. App IAA xét lượt tải tháng ≥ 200K.',
  },
};
// The tab that is about games alone; Nổi bật and Chủ đề nổi bật have a list of each kind.
const GAME_VIEWS = new Set(['linked']);

// The tabs that draw one whole list from /api/<view>, with nothing to filter, sort or page.
const INSIGHTS = { waves: renderWaves, linked: renderLinked };

// The shared list keeps its tab for as long as the browser tab stays open, so looking at the ranking or reloading
// does not lose it. sessionStorage belongs to one browser tab and goes when it closes.
const SHARED_KEY = 'sharedList';

function loadShared() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SHARED_KEY));
    return typeof saved?.token === 'string' ? saved : null;
  } catch {
    return null;
  }
}

function saveShared() {
  try {
    if (state.shared) sessionStorage.setItem(SHARED_KEY, JSON.stringify(state.shared));
    else sessionStorage.removeItem(SHARED_KEY);
  } catch {
    // storage unavailable: the tab lasts until the page reloads
  }
}

// ---------- column definitions ----------

const COLUMNS = [
  { id: 'title', key: 'title', label: t('game'), cls: 'col-game', dir: 'asc', fixed: true },
  { id: 'genre', key: null, label: t('genre') },
  { id: 'beta', key: 'beta', label: 'Ngày Beta', dir: 'desc' },
  { id: 'released', key: 'released', label: t('released'), dir: 'desc' },
  { id: 'installs', key: 'installs', label: t('downloadsTotal'), cls: 'num', dir: 'desc', title: 'Số đo thực tế khi có (với Google Play là số chính xác), không thì số cửa hàng công bố' },
  // Named 'daily', not the 'ipd' it was hidden under before 26/09/2026, so a browser that saved its columns then gets it
  // as a new column (loadColumns): shown, right after Tổng lượt tải.
  { id: 'daily', key: 'ipd', label: t('downloadsDay'), cls: 'num', dir: 'desc', title: 'Chỉ Google Play' },
  { id: 'revenue', key: 'revenue', label: t('revenueMonth'), cls: 'num', field: 'revenue', dir: 'desc', paid: true, title: 'Doanh thu tháng gần nhất theo ước tính, toàn cầu, trước phí cửa hàng' },
  { id: 'downloads', key: 'downloads', label: t('downloadsMonth'), cls: 'num', field: 'downloads', dir: 'desc', paid: true, title: 'Lượt tải tháng gần nhất theo ước tính, toàn cầu. Có cho cả App Store, nơi cửa hàng không công bố số nào' },
  { id: 'trend', key: null, label: t('trend'), head: () => trendHead(true), paid: true, title: '12 tháng gần nhất, mỗi đường một thang riêng' },
  { id: 'revenue_total', key: 'revenue_total', label: t('revenueTotal'), cls: 'num', dir: 'desc', defaultHidden: true, paid: true, title: 'Doanh thu cộng dồn từ ngày phát hành, số ước tính' },
  { id: 'free', key: 'free', label: t('chartFree'), cls: 'num', dir: 'asc', defaultHidden: true, title: 'Thứ tự Top Free trong các game khớp bộ lọc. Dòng #nhỏ bên dưới là hạng gốc trong bảng của thể loại và quốc gia đang chọn. Số nhạt kèm tên thể loại là hạng trong bảng thể loại chính của game chỉ có thể loại đang lọc là thể loại phụ' },
  { id: 'score', key: 'score', label: t('score'), cls: 'num', dir: 'desc', defaultHidden: true },
  { id: 'ratings', key: 'ratings', label: t('ratings'), cls: 'num', dir: 'desc', defaultHidden: true },
  { id: 'rpd', key: 'rpd', label: t('ratingsDay'), cls: 'num', dir: 'desc', defaultHidden: true, title: 'Tốc độ tăng lượt đánh giá, dùng thay lượt tải cho App Store' },
  { id: 'reviews', key: 'reviews', label: t('reviews'), cls: 'num', dir: 'desc', defaultHidden: true, title: 'Số đánh giá có viết nội dung, chỉ Google Play' },
  { id: 'updated', key: 'updated', label: t('updated'), dir: 'desc', defaultHidden: true },
  { id: 'price', key: 'price', label: t('price'), cls: 'num', dir: 'desc', defaultHidden: true },
  { id: 'iap', key: null, label: t('iap'), defaultHidden: true, title: 'Khoảng giá mỗi gói mua trong app, chỉ Google Play' },
  { id: 'ads', key: null, label: t('ads'), defaultHidden: true, title: 'Có quảng cáo hay không, chỉ Google Play' },
  { id: 'content_rating', key: null, label: t('contentRating'), defaultHidden: true },
];
const SORT_KEYS = new Set(COLUMNS.filter(c => c.key).map(c => c.key));
// With both stores a row is a game, and every column but the game holds a line per store listing, level with that
// store's logo in this column, as on the Nổi bật tab.
const STORES_COLUMN = { id: 'stores', key: null, label: 'Cửa hàng', cls: 'signal-stores', head: () => '<span></span>' };
// Apps come from the paid catalogue, never from a store chart, so they have no rank to show or sort by.
const CHART_COLUMNS = new Set(['free']);
// Followed by another column in the sort, a date orders by year (the server does the same, src/db.js sortRows).
const DATE_SORT_KEYS = new Set(['released', 'beta', 'updated']);

// The `then` of a link (key:dir,key:dir): the columns that order the list after the first.
function parseThen(value) {
  const seen = new Set([state.sort]);
  const out = [];
  for (const part of (value ?? '').split(',')) {
    const [key, dir] = part.split(':');
    if (!SORT_KEYS.has(key) || seen.has(key) || (appsShown() && CHART_COLUMNS.has(key))) continue;
    seen.add(key);
    out.push({ key, dir: dir === 'asc' ? 'asc' : 'desc' });
    if (out.length === MAX_THEN_SORTS) break;
  }
  return out;
}

// pos = place among the games matching the filters. When it differs from the store chart rank,
// the chart rank goes on a second line.
function rankCell(pos, rank) {
  if (rank == null) return NIL;
  // The store's own chart rank sits in the tooltip; the cell shows only the place among the filtered games.
  const place = pos ?? rank;
  return place === rank ? String(rank) : `<span title="Hạng trong bảng xếp hạng của cửa hàng: #${rank}">${place}</span>`;
}

// A game listed through a secondary category is charted only under its main one, so that rank stands in, dimmed.
function otherRankCell(rank, category, chart) {
  if (rank == null) return NIL;
  const label = categoryLabel(category);
  const title = `Hạng ${chart} trong bảng ${label}, thể loại chính của game. Store không xếp game vào bảng ${categoryPicker.effective().map(categoryLabel).join(', ')}, vì đó chỉ là thể loại phụ`;
  return `<span class="rank-other" title="${esc(title)}">#${rank}<span class="rank-sub">${esc(label)}</span></span>`;
}

const CELLS = {
  // All games lists each store's listing on its own row, so its link can be copied from there.
  title: a => gameCell(a, true),
  free: a => (a.free_rank == null
    ? otherRankCell(a.free_other_rank, a.free_other_category, 'Top Free')
    : rankCell(a.free_pos, a.free_rank)),
  genre: a => (a.genre ? esc(a.genre) : NIL),
  beta: betaCell,
  released: ageCell,
  daily: a => metric(a.downloads_daily || null),
  // The same total as the detail panel: the paid source's count when it has one (exact for Google Play, whose own figure
  // is a rounded floor such as "100,000,000+", and an estimate that also covers the App Store), else the store's.
  // Google Play's wording stays in the tooltip.
  installs: a => {
    const total = a.downloads_exact ?? a.downloads_lifetime ?? a.installs;
    if (total == null) return NIL;
    return `<span title="${esc([a.installs_text, total.toLocaleString('en-US')].filter(Boolean).join(' · '))}">${compact(total)}</span>`;
  },
  revenue: a => money(a.revenue_month),
  revenue_total: a => money(a.revenue_lifetime),
  downloads: a => compact(a.downloads_month || null),
  trend: a => trendCell(a.monthly, a),
  score: a => (a.score ? `<span class="score">${icon('star')}${a.score.toFixed(1)}</span>` : NIL),
  ratings: a => compact(a.ratings),
  rpd: a => metric(a.ratings_per_day, a.ratings_method),
  reviews: a => compact(a.reviews),
  updated: a => dateCell(a.updated),
  price: a => (a.price == null ? NIL : a.price ? esc(`$${a.price}`) : 'Miễn phí'),
  iap: a => (a.offers_iap && a.iap_range ? esc(a.iap_range.replace(/ per item$/, '')) : yesNo(a.offers_iap)),
  ads: a => yesNo(a.ad_supported),
  content_rating: a => (a.content_rating ? esc(a.content_rating) : NIL),
  stores: a => {
    const logo = STORE_LOGO[a.store];
    const name = STORE_NAME[a.store] ?? a.store;
    return logo ? `<img src="${logo}" alt="${esc(name)}" title="${esc(name)}" width="16" height="16">` : esc(name);
  },
};

function rowHref(a) {
  return a.href || `#app=${a.store}:${encodeURIComponent(a.id)}`;
}

function gameCell(a, withLink = false) {
  const href = rowHref(a);
  const isMobile = a.store === 'gp' || a.store === 'ios';
  const canFav = isMobile || a.store === 'wx' || a.store === 'dy';
  // The store logo carries no text, so it keeps the name it would have said as its alt and tooltip. A signal adding up
  // both stores' figures shows both.
  const logos = (a.stores ?? [a.store]).map(s => {
    const store = esc(STORE_NAME[s] ?? s);
    const logo = STORE_LOGO[s];
    return logo ? `<img class="game-store" src="${logo}" alt="${store}" title="${store}" width="14" height="14">` : '';
  }).join('');
  const devHtml = isMobile
    ? `<a class="dev" href="#dev=${a.store}:${encodeURIComponent(a.id)}" title="Xem các game của nhà phát hành">${esc(a.developer)}</a>`
    : `<span class="dev">${esc(a.developer)}</span>`;
  return `<div class="game">
    ${canFav ? favoriteButton(a.store, a.id, '', a.listings ?? []) : (accountsReady() ? '<span class="favorite-btn" aria-hidden="true"></span>' : '')}
    <img class="game-icon" src="${esc(iconUrl(a.icon, 72))}" alt="" width="36" height="36" loading="lazy" decoding="async" referrerpolicy="no-referrer">
    <div class="game-text">
      <div class="game-head">
        ${logos}
        <a class="game-title" href="${href}" title="${esc(a.title)}">${esc(a.title)}</a>
        ${copyName(a.title)}${withLink && isMobile ? domainLink(a.store, a.id, 'copy-link') : ''}
      </div>
      <div class="game-sub">${devHtml}${newBadge(a.released)}</div>
    </div>
  </div>`;
}

function newBadge(released) {
  const age = daysSince(released);
  if (age == null) return '';
  if (age < 0) return '<span class="badge badge-new">Sắp ra mắt</span>';
  if (age <= 30) return '<span class="badge badge-new">Mới</span>';
  return '';
}

const categoryLabel = key => key.startsWith('am:') ? key.slice(3) : key.startsWith('meta:') ? key.slice(5)
  : key.startsWith('art:') ? key.slice(4) : state.meta?.categories.find(c => c.key === key)?.label ?? key;

// ---------- revenue and downloads ranges (paid) ----------

const RANGE_BOXES = [$('#revenueRange'), $('#installsRange'), $('#dailyRange')];
// Lifetime total downloads reach into the billions for flagship games and apps.
const INSTALLS_STOPS = [0, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8, 2e8, 5e8, 1e9, 2e9, 5e9, 1e10];
// Installs per day run to about 1.3M (Block Blast!, 09/10/2026), below the monthly figures' scale.
const DAILY_STOPS = [0, 100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6];
const redrawRanges = [
  initRangeFilter($('#revenueRange')),
  initRangeFilter($('#installsRange'), { stops: INSTALLS_STOPS }),
  initRangeFilter($('#dailyRange'), { stops: DAILY_STOPS }),
];
const RANGE_KEYS = ['min_revenue', 'max_revenue', 'min_installs', 'max_installs', 'min_daily', 'max_daily'];
const MONEY_KEYS = new Set(['min_revenue', 'max_revenue']);
const COUNT_KEYS = new Set(['min_installs', 'max_installs', 'min_daily', 'max_daily']);

// Without a working key there are no figures to filter on, so the ranges disappear. A disabled fieldset also keeps
// a range left in a bookmarked URL from being sent and silently emptying the table.
function showRanges(on) {
  for (const box of RANGE_BOXES) {
    box.hidden = !on;
    box.disabled = !on;
  }
}

const CHIP_LABELS = {
  q: 'Tìm', category: t('genre'), genre: t('genre'), country: 'Quốc gia', from: `${t('released')} từ`, to: `${t('released')} đến`,
  min_revenue: `${t('revenueMonth')} ≥`, max_revenue: `${t('revenueMonth')} ≤`,
  min_installs: `${t('downloadsTotal')} ≥`, max_installs: `${t('downloadsTotal')} ≤`,
  min_daily: 'Lượt tải ngày ≥', max_daily: 'Lượt tải ngày ≤',
};

const field = name => form.elements[name];
const fieldValue = name => field(name)?.value ?? '';
// Store radio value when a mobile store (Google Play / App Store) is picked; section tabs ('mini', 'steam', ...) are not mobile stores.
const mobileStore = () => {
  const v = fieldValue('store');
  return v === 'gp' || v === 'ios' ? v : '';
};
// The search box looks through the whole database, both stores, whatever the sidebar says.
const searching = () => !sectionShown() && state.view === 'charts' && fieldValue('q').trim() !== '';

// Several countries can be watched at once. Every country that has been synced, in menu order.
let allCountries = [];

const countryFlag = code => `<img class="country-flag" src="${esc(flagUrl(code))}" alt="" width="20" height="15" loading="lazy">`;

// One country reads as its own name, a handful as their codes, more than that as a count.
function countriesText(codes) {
  if (codes.length === 0 || codes.length === allCountries.length) return countryLabel('all');
  if (codes.length === 1) return countryLabel(codes[0]);
  if (codes.length <= 4) return codes.map(c => c.toUpperCase()).join(', ');
  return `${codes.length} quốc gia`;
}

const countryPicker = initMultiSelect({
  input: field('country'),
  button: $('#countryOpen'),
  menu: $('#countryMenu'),
  itemHtml: c => `${countryFlag(c)}<span>${esc(countryLabel(c))}</span>`,
  buttonHtml: codes => {
    const flags = codes.length === allCountries.length ? icon('globe') : codes.slice(0, 4).map(countryFlag).join('');
    return `${flags}<span>${esc(countriesText(codes))}</span>`;
  },
});

// A few categories read as their names, more than that as a count.
function categoriesText(keys) {
  if (keys.length === 0) return categoryLabel('all');
  if (keys.length <= 3) return keys.map(categoryLabel).join(', ');
  return `${keys.length} thể loại`;
}

const categoryPicker = initGameGenrePicker({
  input: field('category'),
  button: $('#categoryOpen'),
  menu: $('#categoryMenu'),
  label: categoryLabel,
});

// Apps are in no category chart, so theirs is another filter: the store's own genres, by name, those of the store
// picked (appGenres in db.js). It keeps its own picks, apart from the games' categories.
let allGenres = [];

const genresText = names => (names.length === 0 || names.length === allGenres.length ? 'Tất cả thể loại'
  : names.length <= 3 ? names.join(', ') : `${names.length} thể loại`);

const genrePicker = initMultiSelect({
  input: field('genre'),
  button: $('#genreOpen'),
  menu: $('#genreMenu'),
  itemHtml: name => `<span>${esc(name)}</span>`,
  buttonHtml: names => `${names.length === 0 || names.length === allGenres.length ? icon('grid') : ''}<span>${esc(genresText(names))}</span>`,
});

// Game classifications are AppMagic's, shared by both stores. Apps keep the stores' own genres.
function setCategoryOptions() {
  const store = mobileStore();
  categoryPicker.setOptions({ ...state.meta.gameTaxonomy, legacy: state.meta.categories.filter(c => c.key !== 'all').map(c => c.key) });
  const genres = state.meta.appGenres ?? {};
  allGenres = store ? genres[store] ?? [] : [...new Set([...genres.gp ?? [], ...genres.ios ?? []])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const genre = field('genre');
  if (genre.value !== 'all') genre.value = genre.value.split(',').filter(g => allGenres.includes(g)).join(',');
  genrePicker.setOptions(allGenres);
}

function displayValue(key, value) {
  if (MONEY_KEYS.has(key)) return `$${formatAmount(Number(value))}`;
  if (COUNT_KEYS.has(key)) return formatAmount(Number(value));
  if (key === 'store') return STORE_NAME[value] ?? value;
  if (key === 'category') return categoriesText(value.split(','));
  if (key === 'genre') return genresText(value.split(','));
  if (key === 'country') return countriesText(value.split(','));
  return value;
}

function renderApplied() {
  const from = fieldValue('from');
  const to = fieldValue('to');
  const isPreset = !to && [...form.querySelectorAll('[data-days]')].some(c => from === dateDaysAgo(Number(c.dataset.days)));
  $('#dateApplied').innerHTML = (from || to) && !isPreset
    ? appliedChip('date', `${from ? `Từ ${from}` : ''}${from && to ? ' ' : ''}${to ? `đến ${to}` : ''}`.trim(), 'khoảng ngày')
    : '';
}

function appliedChip(key, text, label) {
  return `<span class="applied-chip">
    <button type="button" class="applied-edit" data-edit="${esc(key)}" title="Sửa ${esc(label)}">${esc(text)}</button>
    <button type="button" class="applied-x" data-clear="${esc(key)}" aria-label="Bỏ lọc ${esc(label)}">${icon('x')}</button>
  </span>`;
}

function openDateDialog() {
  $('#d-from').value = fieldValue('from');
  $('#d-to').value = fieldValue('to');
  $('#dateError').hidden = true;
  $('#dateDialog').showModal();
  $('#d-from').focus();
}

function submitDateDialog(e) {
  e.preventDefault();
  const from = readDay($('#d-from'));
  const to = readDay($('#d-to'));
  const error = from === null || to === null ? 'Nhập ngày dạng YYYY-MM-DD.'
    : from && to && from > to ? 'Ngày bắt đầu phải trước ngày kết thúc.' : '';
  if (error) {
    $('#dateError').textContent = error;
    $('#dateError').hidden = false;
    $(to === null && from !== null ? '#d-to' : '#d-from').focus();
    return;
  }
  field('from').value = from;
  field('to').value = to;
  form.dispatchEvent(new Event('change'));
  $('#dateDialog').close();
}

// ---------- column visibility and order ----------

const COLUMN_BY_ID = new Map(COLUMNS.map(c => [c.id, c]));
// Game stays pinned on the left; every other column can be hidden and moved.
const MOVABLE_IDS = COLUMNS.filter(c => !c.fixed).map(c => c.id);

const defaultColumns = () => ({ order: MOVABLE_IDS, hidden: new Set(COLUMNS.filter(c => c.defaultHidden).map(c => c.id)) });

// A column added to COLUMNS after a save goes in right after the column it follows there.
function loadColumns() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY));
    if (Array.isArray(saved?.order) && Array.isArray(saved.hidden)) {
      const order = [...new Set(saved.order.filter(id => MOVABLE_IDS.includes(id)))];
      // In COLUMNS order, so the column a new one follows is already placed by the time it is reached.
      MOVABLE_IDS.forEach((id, i) => {
        if (!order.includes(id)) order.splice(i ? order.indexOf(MOVABLE_IDS[i - 1]) + 1 : 0, 0, id);
      });
      return {
        order,
        hidden: new Set(saved.hidden.filter(id => MOVABLE_IDS.includes(id))),
      };
    }
  } catch {
    // unreadable storage: fall back to defaults
  }
  return defaultColumns();
}

function saveColumns() {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify({ order: state.order, hidden: [...state.hidden] }));
  } catch {
    // storage unavailable: keep the choice in memory only
  }
}

// The dialog lists columns in their current order, so applying it keeps the order set by dragging.
function renderColumnsList({ order, hidden }) {
  $('#columnsList').innerHTML = order.filter(id => !COLUMN_BY_ID.get(id).paid || hasPaid()).map(id => `
    <label class="check"><input type="checkbox" name="col" value="${id}" ${hidden.has(id) ? '' : 'checked'}> ${esc(COLUMN_BY_ID.get(id).label)}</label>`).join('');
}

function openColumnsDialog() {
  renderColumnsList(state);
  $('#columnsDialog').showModal();
}

function applyColumns(e) {
  e.preventDefault();
  const boxes = [...$('#columnsList').querySelectorAll('input[name="col"]')];
  const shown = new Set(boxes.map(i => i.value));
  // Paid columns are left out of the dialog when there is no data behind them; they keep their saved place
  // and visibility so a lapsed subscription does not quietly wipe the column setup.
  const kept = id => !shown.has(id);
  state.order = [...boxes.map(i => i.value), ...state.order.filter(kept)];
  state.hidden = new Set([...boxes.filter(i => !i.checked).map(i => i.value), ...[...state.hidden].filter(kept)]);
  const hiddenKeys = new Set(COLUMNS.filter(c => c.key && state.hidden.has(c.id)).map(c => c.key));
  if (hiddenKeys.has(state.sort)) Object.assign(state, DEFAULT_SORT);
  else state.thenBy = state.thenBy.filter(s => !hiddenKeys.has(s.key));
  saveColumns();
  $('#columnsDialog').close();
  scheduleLoad({ resetPage: false, delay: 0 });
}

// Places column `from` right before or after column `to`.
function moveColumn(from, to, after) {
  if (from === to) return;
  const order = state.order.filter(id => id !== from);
  order.splice(order.indexOf(to) + (after ? 1 : 0), 0, from);
  state.order = order;
  saveColumns();
  renderTable();
}

// Whether the paid subscription has produced any data. Without it the paid columns and filters are not
// offered at all, so an expired plan just makes them disappear rather than showing empty columns.
const hasPaid = () => (state.meta?.spy?.apps ?? 0) > 0;

// The server makes a game on both stores one row when no store is picked, which a search never picks.
const bothStores = () => searching() || mobileStore() === '';

const visibleColumns = () => [...COLUMNS.filter(c => c.fixed), ...(bothStores() ? [STORES_COLUMN] : []), ...state.order.map(id => COLUMN_BY_ID.get(id))]
  .filter(c => !state.hidden.has(c.id) && (!c.paid || hasPaid()) && !(appsShown() && CHART_COLUMNS.has(c.id)));

// ---------- filters <-> URL ----------

function filterParams() {
  const params = new URLSearchParams();
  for (const [key, raw] of new FormData(form)) {
    const value = String(raw).trim();
    if (value === '' || (key === 'category' && value === 'all')) continue;
    if (key === 'store' && value !== 'gp' && value !== 'ios') continue;
    params.set(key, value);
  }
  // The store radios are disabled on the tabs that ignore them, which leaves them out of FormData on the way back.
  const store = mobileStore();
  if (store) params.set('store', store);
  return params;
}

function applyParamsToForm(params) {
  for (const el of form.elements) {
    if (!el.name) continue;
    const value = params.get(el.name);
    // No store in the URL is both stores, whose radio has the empty value.
    if (el.name === 'store' && el.type === 'radio') {
      const target = value === 'gp' || value === 'ios' ? value : '';
      el.checked = el.value === target;
    } else if (el.type === 'radio' || el.type === 'checkbox') el.checked = (value ?? '') === el.value;
    else if (el.tagName === 'INPUT') el.value = value ?? '';
  }
  countryPicker.render();
  setCategoryOptions();
  state.kind = ['app', 'mini', 'steam', 'web', 'console', 'trends'].includes(params.get('kind')) ? params.get('kind') : 'game';
  if (sectionShown()) {
    const tab = $(`#f-store-${state.kind}`);
    if (tab) tab.checked = true;
  }
  if (miniShown()) {
    readMiniParams(params);
    state.view = 'charts';
    return;
  }
  if (steamShown()) {
    steamParams = params;
    state.view = 'charts';
    return;
  }
  if (webShown()) {
    webParams = params;
    state.view = 'charts';
    return;
  }
  if (consoleShown()) {
    consoleParams = params;
    state.view = 'charts';
    return;
  }
  if (trendsShown()) {
    trendsParams = params;
    state.view = 'charts';
    return;
  }
  // A link opens its list, which replaces the one this browser tab kept.
  const shared = params.get('shared');
  if (shared && shared !== state.shared?.token) {
    state.shared = { token: shared, owner: null };
    saveShared();
  }
  // Apps have no tab of those that are about games; such a link opens the list of apps.
  const view = appsShown() && GAME_VIEWS.has(params.get('view')) ? null : params.get('view');
  if (shared) state.view = 'shared';
  else if (view === 'signals') {
    state.view = 'signals';
    state.signalTags = new Set((params.get('tags') ?? '').split(',').filter(tag => tag in GROUP_LABELS && (!appsShown() || APP_GROUPS.has(tag))));
    // Here `q` is this tab's search, not the ranking's.
    signalQuery.value = params.get('q') ?? '';
    field('q').value = '';
    signalHideLocal.checked = params.get('local') === '0';
    state.signalSort = SIGNAL_SORT_KEYS.has(params.get('sort')) ? params.get('sort') : null;
    state.signalDir = params.get('dir') === 'asc' ? 'asc' : 'desc';
    state.page = Math.max(1, Number(params.get('page')) || 1);
    return;
  }
  else if (Object.hasOwn(INSIGHTS, view)) {
    state.view = view;
    return;
  }
  else state.view = view === 'favorites' && signedIn() ? 'favorites' : 'charts';
  const sort = params.get('sort');
  if (SORT_KEYS.has(sort) && !(appsShown() && CHART_COLUMNS.has(sort))) state.sort = sort;
  state.dir = params.get('dir') === 'desc' ? 'desc' : params.get('dir') === 'asc' ? 'asc' : COLUMNS.find(c => c.key === state.sort).dir;
  state.thenBy = parseThen(params.get('then'));
  state.page = Math.max(1, Number(params.get('page')) || 1);
  state.playlist = Number(params.get('playlist')) || null;
}

// An input[type=hidden] keeps its value in the value content attribute, so form.reset() leaves it as is.
// The date range, the countries and the categories all live in hidden inputs, so they are cleared here.
function resetHiddenFields() {
  for (const el of form.elements) {
    if (el.type === 'hidden') el.value = '';
  }
  countryPicker.reset();
  categoryPicker.reset();
  genrePicker.reset();
}

function clearField(name) {
  if (name === 'q' && state.view === 'signals') {
    signalQuery.value = '';
    return;
  }
  if (name === 'date') {
    field('from').value = '';
    field('to').value = '';
    return;
  }
  if (name === 'category' || name === 'country' || name === 'genre') {
    ({ category: categoryPicker, country: countryPicker, genre: genrePicker })[name].reset();
    return;
  }
  for (const el of form.elements) {
    if (el.name !== name) continue;
    if (el.type === 'radio' || el.type === 'checkbox') el.checked = el.value === '';
    else el.value = '';
  }
}

function dateDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toLocaleDateString('en-CA');
}

// ---------- data loading ----------

// The last pages of Tất cả game as the server sent them, by URL, most recently used last.
const shownLists = new Map();
const SHOWN_LISTS_MAX = 5;

let debounceTimer;
function scheduleLoad({ resetPage = true, delay = 250 } = {}) {
  if (resetPage) state.page = 1;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(load, delay);
}

async function load() {
  const reqId = ++state.reqId;
  const place = pending;
  pending = null;
  // The WeChat | Douyin section draws itself, from its own URL parameters.
  if (miniShown()) {
    renderView();
    pager.innerHTML = '';
    await loadMinigames();
    return;
  }
  if (steamShown()) {
    renderView();
    pager.innerHTML = '';
    const steam = await steamUi();
    if (steamParams) steam.readSteamParams(steamParams);
    steamParams = null;
    if (reqId === state.reqId && steamShown()) await steam.loadSteam();
    return;
  }
  if (webShown()) {
    renderView();
    pager.innerHTML = '';
    const web = await webUi();
    if (webParams) web.readWebParams(webParams);
    webParams = null;
    if (reqId === state.reqId && webShown()) await web.loadWebGames();
    return;
  }
  if (consoleShown()) {
    renderView();
    pager.innerHTML = '';
    const con = await consoleUi();
    if (consoleParams) con.readConsoleParams(consoleParams);
    consoleParams = null;
    if (reqId === state.reqId && consoleShown()) await con.loadConsole();
    return;
  }
  if (trendsShown()) {
    renderView();
    pager.innerHTML = '';
    const tr = await trendsUi();
    if (trendsParams) tr.readTrendsParams(trendsParams);
    trendsParams = null;
    if (reqId === state.reqId && trendsShown()) await tr.loadTrends();
    return;
  }
  // Saved games and a search ignore the sidebar, so their URL carries none of it; the form keeps its values for the
  // way back.
  const signals = state.view === 'signals';
  const params = state.view === 'shared' ? new URLSearchParams({ shared: state.shared.token })
    : state.view === 'favorites' || signals || INSIGHTS[state.view] ? new URLSearchParams({ view: state.view })
      : searching() ? new URLSearchParams({ q: fieldValue('q').trim() }) : filterParams();
  // Apps are in no chart: the categories and countries picked stay in the form for the games, and the genres picked
  // for the apps while games are shown. Every genre ticked is no filter.
  if (appsShown()) {
    params.set('kind', 'app');
    params.delete('category');
    params.delete('country');
    if (params.get('genre') === 'all') params.delete('genre');
  } else params.delete('genre');
  // In the labels' own order, so one choice always makes the same link.
  const tags = Object.keys(GROUP_LABELS).filter(tag => state.signalTags.has(tag)).join(',');
  if (signals && tags) params.set('tags', tags);
  // Looked up in the whole list: the groups stay picked for when the box is cleared, but are not applied.
  const q = signals ? signalQuery.value.trim() : '';
  if (q) params.set('q', q);
  // The signals keep their own order, and their own sort.
  // Games of the Chinese, Taiwanese, Japanese and Korean stores stay in unless the box is ticked (unticked by default
  // since 14/10/2026, the user's call).
  const signalOrder = { ...(signalHideLocal.checked ? { local: 0 } : {}), ...(state.signalSort ? { sort: state.signalSort, dir: state.signalDir } : {}) };
  if (signals) for (const [key, value] of Object.entries(signalOrder)) params.set(key, value);
  // The sidebar's figure ranges narrow this tab too; a disabled box (no paid data) sends nothing, as on Tất cả game.
  const signalRanges = signals ? [...new FormData(form)].filter(([key, value]) => RANGE_KEYS.includes(key) && value !== '') : [];
  for (const [key, value] of signalRanges) params.set(key, value);
  // Đã lưu draws the Nổi bật table, which sorts by one column.
  const thenBy = savedList() ? [] : state.thenBy;
  if (!signals && !INSIGHTS[state.view] && (state.sort !== DEFAULT_SORT.sort || state.dir !== DEFAULT_SORT.dir || thenBy.length)) {
    params.set('sort', state.sort);
    params.set('dir', state.dir);
    if (thenBy.length) params.set('then', thenBy.map(s => `${s.key}:${s.dir}`).join(','));
  }
  if (state.page > 1 && !INSIGHTS[state.view]) params.set('page', state.page);
  if (savedList() && state.playlist !== null) params.set('playlist', state.playlist);
  history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);

  renderView();
  renderChips(params);
  renderDateChips();
  renderApplied();
  // Reset, a cleared chip and a URL all change the number boxes without touching the sliders.
  for (const redraw of redrawRanges) redraw();
  let chartsUrl = null;
  let kept;
  if (!signals && !INSIGHTS[state.view]) {
    params.set('page_size', PAGE_SIZE);
    chartsUrl = `/api/apps?${params}`;
    // Tất cả game draws the list it last got for this URL at once, then the fresh one only if it differs.
    kept = state.view === 'charts' ? shownLists.get(chartsUrl) : undefined;
  }
  if (!state.loadedOnce && !kept) {
    tbody.innerHTML = skeletonRows();
    $('#resultsTitle').textContent = '';
  }
  const busyTimer = setTimeout(() => tableWrap.classList.add('is-loading'), 150);
  tableWrap.setAttribute('aria-busy', 'true');

  try {
    if (signals) {
      const data = await api(`/api/signals?${new URLSearchParams({ page: state.page, tags, q, ...signalOrder, ...Object.fromEntries(signalRanges), ...(appsShown() ? { kind: 'app' } : {}) })}`);
      if (reqId !== state.reqId) return;
      stateBox.hidden = true;
      state.signalRows = data.rows;
      renderSignals(data, state.signalTags, gameCell, q !== '', { sort: state.signalSort, dir: state.signalDir }, appsShown());
      $('#signalCount').textContent = `${data.total.toLocaleString('en-US')} ${noun()}`;
      // A search looks through every market, as it does through every group.
      signalHideLocal.disabled = q !== '';
      renderPager(data);
      scrollBack(place);
      return;
    }
    if (INSIGHTS[state.view]) {
      const data = await api(`/api/${state.view}${appsShown() ? '?kind=app' : ''}`);
      if (reqId !== state.reqId) return;
      stateBox.hidden = true;
      INSIGHTS[state.view](data, place?.opened, noun());
      pager.innerHTML = '';
      if (place?.wave != null) flashWave(place.wave);
      else scrollBack(place);
      return;
    }
    if (kept) {
      clearTimeout(busyTimer);
      renderResults(JSON.parse(kept));
      scrollBack(place);
    }
    const data = await api(chartsUrl);
    if (reqId !== state.reqId) return;
    state.loadedOnce = true;
    if (state.view === 'charts') {
      const json = JSON.stringify(data);
      shownLists.delete(chartsUrl);
      shownLists.set(chartsUrl, json);
      if (shownLists.size > SHOWN_LISTS_MAX) shownLists.delete(shownLists.keys().next().value);
      if (json === kept) return;
    }
    renderResults(data);
    if (!kept) scrollBack(place);
  } catch (err) {
    if (reqId !== state.reqId) return;
    // The owner made a new link, so there is nothing to retry.
    if (state.view === 'shared' && err.status === 404) {
      tableWrap.hidden = true;
      savedView.hidden = true;
      playlistBar.hidden = true;
      pager.innerHTML = '';
      showState('alert', err.message);
    } else {
      renderError(err.message);
    }
  } finally {
    if (reqId === state.reqId) {
      clearTimeout(busyTimer);
      tableWrap.classList.remove('is-loading');
      tableWrap.removeAttribute('aria-busy');
    }
  }
}

// The owner's note under the table: when the last sync ended, and that it failed when it did.
function renderSyncNote(last) {
  const note = $('#syncNote');
  note.hidden = !isOwner || !last;
  if (note.hidden) return;
  const at = new Date(last.finished_at ?? last.started_at);
  const pad = n => String(n).padStart(2, '0');
  note.textContent = `Đồng bộ lần cuối: ${pad(at.getDate())}/${pad(at.getMonth() + 1)} ${pad(at.getHours())}:${pad(at.getMinutes())}${last.error ? ' · lỗi' : ''}`;
}

async function loadMeta() {
  state.meta = await api('/api/meta');
  const { meta } = state;
  renderSyncNote(meta.lastSync);

  setCategoryOptions();

  const countries = meta.countries.length ? meta.countries : ['us'];
  // The synced countries with the US in front.
  allCountries = [...(countries.includes('us') ? ['us'] : []), ...countries.filter(c => c !== 'us')];
  countryPicker.setOptions(allCountries);

  const gp = meta.counts.gp ?? 0;
  const ios = meta.counts.ios ?? 0;
  const extra = meta.extraCounts ?? {};
  const gameCountsByPlatform = {
    gp,
    ios,
    mini: extra.mini ?? 0,
    steam: extra.steam ?? 0,
    web: extra.web ?? 0,
    console: extra.console ?? 0,
  };
  const totalGames = meta.totalGames
    ?? Object.values(gameCountsByPlatform).reduce((sum, n) => sum + n, 0);
  const shownPlatforms = PLATFORM_META.filter(p => p.key === 'gp' || p.key === 'ios' || gameCountsByPlatform[p.key] > 0);
  const gameParts = shownPlatforms.map(p => platformCount(p.logo, p.name, gameCountsByPlatform[p.key]));
  const gameTitle = `Tổng ${totalGames.toLocaleString('en-US')} game (${shownPlatforms.map(p => `${p.name}: ${gameCountsByPlatform[p.key].toLocaleString('en-US')}`).join(' · ')})`;
  const apps = meta.appCounts ?? {};
  const totalApps = (apps.gp ?? 0) + (apps.ios ?? 0);
  $('#syncMeta').innerHTML = totalGames + totalApps > 0
    ? metaLines([
      ['Dữ liệu', `${esc(meta.latestDay)} / ${countries.length} quốc gia`],
      ['Số game', `<strong class="meta-total">${totalGames.toLocaleString('en-US')}</strong> · ${gameParts.join(' · ')}`, gameTitle],
      ...(totalApps ? [['Số app', `<strong class="meta-total">${totalApps.toLocaleString('en-US')}</strong> · ${storeCount('gp', apps.gp ?? 0)} · ${storeCount('ios', apps.ios ?? 0)}`]] : []),
    ])
    : '<div class="meta-line"><span>Chưa có dữ liệu</span></div>';
  showRanges(hasPaid() && !!meta.spy?.search);
}

const PLATFORM_META = [
  { key: 'gp', name: 'Google Play', logo: '/img/googleplay.svg' },
  { key: 'ios', name: 'App Store', logo: '/img/appstore.svg' },
  { key: 'mini', name: 'WeChat · Douyin', logo: '/img/wechat.svg' },
  { key: 'steam', name: 'Steam', logo: '/img/steam.svg' },
  { key: 'web', name: 'Web Game', logo: '/img/webgame.svg' },
  { key: 'console', name: 'Console', logo: '/img/console.svg' },
];

// The store/platform logo stands in for the name, which stays on as its alt and tooltip.
const platformCount = (logo, name, n) =>
  `<span class="meta-store"><img src="${logo}" alt="${esc(name)}" title="${esc(name)}" width="12" height="12">${n.toLocaleString('en-US')}</span>`;
const storeCount = (store, n) => platformCount(STORE_LOGO[store], STORE_NAME[store], n);

// One fact per line, so the block reads top to bottom instead of as one long sentence.
const metaLines = rows => rows.map(([label, value, title]) =>
  `<div class="meta-line"><span class="meta-label">${esc(label)}</span><span class="meta-value"${title ? ` title="${esc(title)}"` : ''}>${value}</span></div>`).join('');

// Re-reads meta and results, used after a sync finishes.
async function refresh() {
  refreshCredits();
  await loadMeta();
  scheduleLoad({ resetPage: false, delay: 0 });
}

// ---------- rendering ----------

function renderHead() {
  const cols = visibleColumns();
  rerender($('#headRow'), cols.map(c => {
    const cls = c.cls ? ` class="${c.cls}"` : '';
    const title = c.title ? ` title="${esc(c.title)}"` : '';
    const drag = c.fixed ? '' : ` draggable="true" data-col="${c.id}"`;
    const label = c.id === 'title' && appsShown() ? 'App' : c.label;
    if (!c.key) return `<th scope="col"${cls}${title}${drag}>${c.head ? c.head() : `<span>${esc(label)}</span>`}</th>`;
    // Sorted by several columns, each shows its place in the order; aria-sort goes on the first alone, as ARIA asks.
    const sorts = [{ key: state.sort, dir: state.dir }, ...state.thenBy];
    const at = sorts.findIndex(s => s.key === c.key);
    const sorted = sorts[at];
    const ariaSort = at === 0 ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    const thCls = at > 0 ? ` class="${c.cls ? `${c.cls} ` : ''}is-sorted"` : cls;
    const arrow = sorted ? icon(sorted.dir === 'asc' ? 'up' : 'down') : icon('sort');
    const byYear = sorted && at < sorts.length - 1 && DATE_SORT_KEYS.has(c.key);
    const rank = sorted && sorts.length > 1
      ? `<span class="sort-rank"${byYear ? ' title="Xếp theo năm, trong mỗi năm theo cột sắp xếp tiếp theo"' : ''}>${at + 1}${byYear ? ' · năm' : ''}</span>` : '';
    const hint = `${c.title ? `${c.title}\n\n` : ''}Shift+click: sắp xếp thêm theo cột này (tối đa ${MAX_THEN_SORTS + 1} cột)`;
    return `<th scope="col"${thCls}${ariaSort} title="${esc(hint)}"${drag}><button type="button" class="sort-btn" data-sort="${c.key}">${esc(label)}${arrow}${rank}</button></th>`;
  }).join(''), 'data-sort');
}

// Đã lưu and a shared list draw the Nổi bật table, whose columns sort under the ranking's keys.
const savedView = $('#savedView');
const playlistBar = $('#playlistBar');
const SAVED_SORT_KEYS = { released: 'released', beta: 'beta', daily: 'daily', revenue_month: 'revenue', downloads_month: 'downloads' };
const savedList = () => state.view === 'favorites' || state.view === 'shared';
// The head names the Nổi bật keys, so the order it is drawn with speaks them too.
const savedOrder = () => ({ sort: Object.keys(SAVED_SORT_KEYS).find(k => SAVED_SORT_KEYS[k] === state.sort) ?? null, dir: state.dir });

// A game on both stores has a line per listing in every column but its own.
const cellHtml = (c, a) => (a.listings && c.id !== 'title'
  ? a.listings.map(l => `<div class="signal-line">${CELLS[c.id](l)}</div>`).join('') : CELLS[c.id](a));

function rowHtml(a) {
  const href = rowHref(a);
  const cells = visibleColumns().map(c => `<td class="${c.cls ?? ''}"${c.field ? ` data-field="${c.field}"` : ''}>${cellHtml(c, a)}</td>`).join('');
  const fresh = !a.fresh || !isOwner ? ''
    : a.freshLatest ? ' class="is-fresh is-fresh-latest" title="Mới - sync gần nhất"' : ' class="is-fresh" title="Mới - sync 1 tháng"';
  return `<tr data-href="${href}"${fresh}>${cells}</tr>`;
}

function skeletonRows() {
  const cells = visibleColumns().map(c => `<td class="${c.cls ?? ''}"><span class="skeleton" style="width:${c.id === 'title' ? 70 : 60}%"></span></td>`).join('');
  return Array.from({ length: 10 }, () => `<tr class="skeleton-row" aria-hidden="true">${cells}</tr>`).join('');
}

function fillMonthly({ store, id }, monthly) {
  if (!monthly) return;
  rememberChart(store, id, monthly);
  shownLists.clear();
  const apply = l => {
    if (l.store !== store || l.id !== id) return false;
    l.monthly = monthly;
    return true;
  };
  const [rows, table, html] = state.view === 'signals' ? [state.signalRows, $('#signalsBody tbody'), signalRowHtml]
    : savedList() ? [state.rows, savedView.querySelector('tbody'), signalRowHtml]
      : state.view === 'charts' ? [state.rows, tbody, rowHtml] : [];
  rows?.forEach((row, i) => {
    if (![row, ...(row.listings ?? [])].map(apply).includes(true)) return;
    const tr = table?.children[i];
    if (!tr) return;
    tr.insertAdjacentHTML('afterend', html(row));
    if (tr.draggable) tr.nextElementSibling.draggable = true;
    tr.remove();
  });
}

// Sensor Tower's figures a game's page just fetched fill that listing's 0s in the rows on screen, as the server now
// does (listApps), each row redrawn where it is: the list keeps its order until the view changes, which gets the
// server's order (the user's call, 28/09/2026: a row moving away lost the game just looked at).
function fillSensorTower({ store, id }, { revenue, downloads }) {
  const fill = l => {
    if (l.store !== store || l.id !== id) return false;
    const before = [l.revenue_month, l.downloads_month];
    if (!l.revenue_month && revenue >= 5000) l.revenue_month = revenue;
    if (!l.downloads_month && downloads >= 5000) l.downloads_month = downloads;
    return l.revenue_month !== before[0] || l.downloads_month !== before[1];
  };
  const [rows, table, html] = state.view === 'signals' ? [state.signalRows, $('#signalsBody tbody'), signalRowHtml]
    : savedList() ? [state.rows, savedView.querySelector('tbody'), signalRowHtml]
      : state.view === 'charts' ? [state.rows, tbody, rowHtml] : [];
  rows?.forEach((row, i) => {
    // Every listing is looked at: a game's row repeats its first listing's figures.
    if (![row, ...(row.listings ?? [])].map(fill).includes(true)) return;
    const tr = table?.children[i];
    if (!tr) return;
    tr.insertAdjacentHTML('afterend', html(row));
    if (tr.draggable) tr.nextElementSibling.draggable = true;
    tr.remove();
  });
}

// Kept rows let a column move re-render without asking the server again.
function renderTable() {
  renderHead();
  tbody.innerHTML = state.rows.map(rowHtml).join('');
}

function renderResults({ total, page, pageSize, rows, owner, playlist, playlists }) {
  const { meta } = state;
  const counts = (appsShown() ? meta.appCounts : meta.counts) ?? {};
  const extra = meta.extraCounts ?? {};
  const hasData = appsShown()
    ? (counts.gp ?? 0) + (counts.ios ?? 0) > 0
    : (counts.gp ?? 0) + (counts.ios ?? 0) + (extra.mini ?? 0) + (extra.steam ?? 0) + (extra.web ?? 0) + (extra.console ?? 0) > 0;
  const favorites = state.view === 'favorites';
  const shared = state.view === 'shared';
  const count = `${total.toLocaleString('en-US')} ${noun()}`;
  if (shared) {
    if (owner && owner !== state.shared.owner) {
      state.shared.owner = owner;
      saveShared();
      renderView();
    }
    $('#resultsTitle').textContent = owner ? `Danh sách của ${owner}` : 'Danh sách game';
    $('#resultsSub').textContent = count;
  } else {
    $('#resultsTitle').textContent = count;
    // The categories and countries the ranking covers show as badges among the filter chips.
    $('#resultsSub').textContent = '';
  }

  state.rows = rows;
  if (savedList()) {
    // The server's answer: an unknown playlist, or one removed since, shows the default one.
    state.playlist = playlist;
    renderPlaylists(playlists, playlist, favorites);
    savedView.innerHTML = rows.length ? signalTable(rows, sortHead(savedOrder()), gameCell) : '';
    savedView.hidden = !rows.length;
    // The person's own games go to another playlist by dragging a row onto its button.
    if (favorites) for (const row of savedView.querySelectorAll('tbody tr')) row.draggable = true;
  } else {
    renderTable();
    tableWrap.hidden = rows.length === 0;
  }

  if (!hasData) {
    showState('database', 'Chưa có dữ liệu', 'Bấm Đồng bộ dữ liệu để tải bảng xếp hạng và thông tin game từ Google Play và App Store.', 'Đồng bộ dữ liệu', openSyncDialog);
  } else if ((favorites || shared) && !rows.length) {
    showState('star', playlists.some(p => p.count) ? 'Playlist trống' : `Chưa lưu ${noun()} nào`);
  } else if (searching() && !rows.length) {
    showState('search', `Không có ${noun()} nào khớp tìm kiếm`);
  } else if (!rows.length) {
    showState('search', `Không có ${noun()} nào khớp bộ lọc`, 'Thử nới điều kiện hoặc bỏ bớt bộ lọc.', 'Xóa bộ lọc', () => form.reset());
  } else {
    stateBox.hidden = true;
  }

  renderPager({ total, page, pageSize, rows });
}

function renderPager({ total, page, pageSize, rows }) {
  if (!rows.length) pager.innerHTML = '';
  else rerender(pager, pagerHtml({ total, page, pageSize, count: rows.length }), 'data-nav');
}

function showState(iconName, title, text, action, onAction) {
  stateBox.innerHTML = `${icon(iconName)}<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
    ${action ? `<button type="button" class="btn btn-primary">${esc(action)}</button>` : ''}`;
  stateBox.querySelector('button')?.addEventListener('click', onAction);
  stateBox.hidden = false;
}

// The tabs, and a sidebar that stays visible but out of use while saved games, the signals or a search are shown.
// Đã lưu exists only while accounts work; signed out, clicking it says so (see the tabs' click handler). A shared list
// gets a tab of its own, until it is closed or the browser tab is.
function renderView() {
  const saved = state.view !== 'charts';
  const signals = state.view === 'signals';
  const insights = !!INSIGHTS[state.view];
  const apps = appsShown();
  const mini = miniShown();
  const section = sectionShown();
  for (const tab of $('#viewTabs').querySelectorAll('[data-view]')) tab.setAttribute('aria-pressed', String(tab.dataset.view === state.view));
  // Dedicated sections (WeChat, Steam, Web, Console, Trends) sit on the store switch with Game picked; none has apps.
  $(`#kind-${section ? 'game' : state.kind}`).checked = true;
  if (section) {
    const activeTab = $(`#f-store-${state.kind}`);
    if (activeTab) activeTab.checked = true;
  } else if (SECTION_KINDS.has(fieldValue('store'))) {
    $('#f-store-all').checked = true;
  }
  $('#f-store-mini').disabled = $('#f-store-steam').disabled = $('#f-store-web').disabled = $('#f-store-console').disabled = $('#f-store-trends').disabled = apps;
  for (const view of GAME_VIEWS) $(`[data-view="${view}"]`).hidden = apps;
  $('[data-view="charts"]').textContent = apps ? 'Tất cả app' : 'Tất cả game';
  $('[data-view="signals"]').textContent = apps ? 'App nổi bật' : 'Game nổi bật';
  // With nothing listed the tab is off.
  $('[data-view="signals"]').disabled = !(apps ? state.meta?.signals?.apps : state.meta?.signals?.total);
  $('#signalHideLocalLabel').textContent = `Ẩn ${noun()} Trung, Đài, Nhật, Hàn`;
  signalQuery.placeholder = `Tìm ${noun()} hoặc nhà phát hành`;
  // Neither the charts' categories nor their countries say anything about apps.
  $('#categoryOpen').closest('.field').hidden = apps;
  $('#genreField').hidden = !apps;
  $('#countryOpen').closest('.field').hidden = apps;
  field('q').placeholder = `Tìm ${noun()} hoặc nhà phát hành`;
  $('[data-view="favorites"]').hidden = !accountsReady();
  $('#signalsView').hidden = !signals;
  $('#insightsView').hidden = !insights;
  const basket = !apps && state.view === 'charts' && !mobileStore()
    ? 'Tất cả nền tảng: Mobile (GP & App Store doanh thu tháng ≥ $5K hoặc lượt tải ≥ 10K), WeChat · Douyin, Steam, Web Game & Console'
    : BASKET[noun()][state.view];
  $('#basketNote').textContent = basket ?? '';
  $('#basketNote').hidden = !basket;
  // The tab says what the list is; only the date of its data sits above it. Đã lưu's count is on its tab already.
  $('#resultsTitle').hidden = signals || insights || state.view === 'favorites';
  // Game nổi bật keeps its filters and its search on one line of its own, so the empty head would only leave a gap.
  $('#resultsHead').hidden = signals;
  tableWrap.hidden = section || signals || insights || savedList();
  if (!savedList()) savedView.hidden = playlistBar.hidden = true;
  else playlistBar.hidden = false;
  $('#columnsOpen').hidden = signals || insights || savedList();
  $('#sharedTab').hidden = !state.shared;
  const label = state.shared?.owner ? `Danh sách của ${state.shared.owner}` : 'Danh sách chia sẻ';
  $('#sharedTabLabel').textContent = label;
  $('#sharedTabLabel').title = label;
  // Game nổi bật takes the figure ranges alone, and none of them while its own search looks through the whole list.
  const rangesOnly = signals && !signalQuery.value.trim();
  form.inert = (saved && !rangesOnly) || searching();
  for (const el of form.children) if (!RANGE_BOXES.includes(el)) el.inert = rangesOnly;
  // The stores are part of the form, outside it; on dedicated sections the mobile store buttons stay enabled to switch back.
  const disableMobileStores = !section && (saved || searching());
  for (const radio of $('#storeSwitch').querySelectorAll('input:not(#f-store-mini):not(#f-store-steam):not(#f-store-web):not(#f-store-console):not(#f-store-trends)')) radio.disabled = disableMobileStores;
  $('#filters').classList.toggle('is-off', !section && ((saved && !rangesOnly) || searching()));
  field('q').hidden = saved;
  // A search looks through the whole database, whatever the filters say, so the owner's chip would do nothing.
  $('#freshBox').hidden = !isOwner || saved || searching();
  $('#monthBox').hidden = saved || searching();
  $('#linkedQuery').hidden = state.view !== 'linked';
  $('#shareOpen').hidden = state.view !== 'favorites';
  // Dedicated multi-platform sections have their own bar and table, and none of the mobile tabs, filters or columns.
  $('#miniView').hidden = !mini;
  $('#steamView').hidden = !steamShown();
  $('#webView').hidden = !webShown();
  $('#consoleView').hidden = !consoleShown();
  $('#trendsView').hidden = !trendsShown();
  $('#steamFilters').hidden = !steamShown();
  $('#webFilters').hidden = !webShown();
  $('#consoleFilters').hidden = !consoleShown();
  $('#trendsFilters').hidden = !trendsShown();
  $('#viewTabs').hidden = section;
  form.hidden = section;
  if (section) {
    tableWrap.hidden = savedView.hidden = playlistBar.hidden = $('#basketNote').hidden = $('#linkedQuery').hidden = $('#signalsView').hidden = $('#insightsView').hidden = $('#resultsHead').hidden = $('#columnsOpen').hidden = true;
    stateBox.hidden = true;
  }
  syncSlidingIndicators();
}

// Each tab's page, order and scroll, kept as it is left, so that coming back to it finds it where it was.
const places = new Map();
// What the next list drawn starts from: its tab's kept place, or on Chủ đề nổi bật a theme to light up.
let pending = null;
// The box a tab's list scrolls in. On a narrow screen the page scrolls instead, so its offset is kept as well.
const scrollBox = view => (view === 'charts' ? tableWrap : view === 'signals' ? $('#signalsBody') : INSIGHTS[view] ? $('#insightsView') : savedView);

function setView(view) {
  if (view === state.view) return;
  const box = scrollBox(state.view);
  places.set(state.view, { list: { page: state.page, sort: state.sort, dir: state.dir, thenBy: state.thenBy, playlist: state.playlist }, top: box.scrollTop, left: box.scrollLeft, pageY: scrollY, opened: openedWaves() });
  state.view = view;
  pending = places.get(view) ?? null;
  if (pending) Object.assign(state, pending.list);
  // Đã lưu and a shared list are two people's playlists.
  else state.playlist = null;
  // All of INSIGHTS draw in the same box: another's list must not show under this tab while its own loads.
  $('#insightsView').innerHTML = '';
  renderView();
  scheduleLoad({ resetPage: !pending, delay: 0 });
}

function scrollBack(place) {
  if (!place) return;
  const box = scrollBox(state.view);
  box.scrollTop = place.top;
  box.scrollLeft = place.left;
  scrollTo(0, place.pageY);
}

function closeShared() {
  state.shared = null;
  saveShared();
  // The close button is about to disappear, so focus goes to the ranking's tab.
  $('[data-view="charts"]').focus();
  if (state.view === 'shared') setView('charts');
  else renderView();
}

function renderError(message) {
  tableWrap.hidden = true;
  savedView.hidden = true;
  playlistBar.hidden = true;
  $('#signalsView').hidden = true;
  $('#insightsView').hidden = true;
  pager.innerHTML = '';
  showState('alert', 'Không tải được dữ liệu', `${message}. Kiểm tra server còn chạy rồi thử lại.`, 'Thử lại', () => scheduleLoad({ resetPage: false, delay: 0 }));
}

// On the ranking, every category or every country shows as well, as a badge without the x: it filters nothing.
// Country "all" stays in the URL, where it means the same as no country.
function renderChips(params) {
  const list = $('#activeChips');
  const hadFocus = list.contains(document.activeElement);
  const applied = new Map([...params].filter(([key, value]) => CHIP_LABELS[key] && !(key === 'country' && value === 'all')));
  const scope = state.view === 'charts' && !searching() && !appsShown() ? ['category', 'country'] : [];
  list.innerHTML = [...new Set([...scope, ...applied.keys()])]
    .map(key => {
      if (!applied.has(key)) return `<span class="chip chip-static">${esc(key === 'category' ? categoryLabel('all') : countryLabel('all'))}</span>`;
      const text = `${CHIP_LABELS[key]}: ${displayValue(key, applied.get(key))}`;
      return `<button type="button" class="chip" data-clear="${esc(key)}" aria-label="Bỏ lọc ${esc(text)}">${esc(text)}${icon('x')}</button>`;
    })
    .join('');
  if (hadFocus) (list.querySelector('[data-clear]') ?? $('#results')).focus();
}

function renderDateChips() {
  const from = fieldValue('from');
  const to = fieldValue('to');
  for (const chip of form.querySelectorAll('[data-days]')) {
    chip.setAttribute('aria-pressed', String(!to && from === dateDaysAgo(Number(chip.dataset.days))));
  }
}

// ---------- events ----------

form.addEventListener('input', () => scheduleLoad());
// The search sits above the table, outside the form it belongs to, so its typing never bubbles to the form.
field('q').addEventListener('input', () => scheduleLoad());
// The Mới chips sit above the table too, outside their form; the last sync is part of the 5, so one at a time.
const freshBoxes = [...$('#freshBox').querySelectorAll('input')];
for (const box of freshBoxes) {
  box.addEventListener('change', () => {
    if (box.checked) for (const other of freshBoxes) other.checked = other === box;
    scheduleLoad({ delay: 0 });
  });
}
// Like the Mới chips, outside the form it belongs to.
$('#monthBox').addEventListener('change', () => scheduleLoad({ delay: 0 }));
signalQuery.addEventListener('input', () => scheduleLoad());
signalHideLocal.addEventListener('change', () => scheduleLoad({ delay: 0 }));
form.addEventListener('change', e => {
  if (e.target.name === 'store') setCategoryOptions();
  scheduleLoad();
});
form.addEventListener('submit', e => e.preventDefault());
form.addEventListener('reset', () => setTimeout(() => {
  resetHiddenFields();
  // Reset puts the store back to both, whose categories differ from a single store's.
  setCategoryOptions();
  syncSlidingIndicators();
  scheduleLoad({ delay: 0 });
}));

form.addEventListener('click', e => {
  const chip = e.target.closest('[data-days]');
  if (chip) {
    const pressed = chip.getAttribute('aria-pressed') === 'true';
    field('from').value = pressed ? '' : dateDaysAgo(Number(chip.dataset.days));
    field('to').value = '';
    scheduleLoad({ delay: 0 });
    return;
  }
  // The custom date range is the only applied chip left in the sidebar.
  if (e.target.closest('[data-edit]')) {
    openDateDialog();
    return;
  }
  const clear = e.target.closest('[data-clear]');
  if (clear) {
    clearField(clear.dataset.clear);
    scheduleLoad({ delay: 0 });
  }
});

$('#dateCustomOpen').addEventListener('click', openDateDialog);
initDatePicker($('#d-from'));
initDatePicker($('#d-to'));
$('#dateForm').addEventListener('submit', submitDateDialog);
for (const btn of document.querySelectorAll('dialog [data-close]')) btn.addEventListener('click', () => btn.closest('dialog').close());

$('#columnsOpen').addEventListener('click', openColumnsDialog);
$('#columnsForm').addEventListener('submit', applyColumns);
$('#columnsDefault').addEventListener('click', () => renderColumnsList(defaultColumns()));
// Closing without submitting drops the ticks: the list is rebuilt from the saved state every time it opens.
$('#columnsClose').addEventListener('click', () => $('#columnsDialog').close());
// A click on the dialog element itself is a click on the backdrop.
$('#columnsDialog').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.close();
});

// Dropping a header on another one puts it on the side of the target where the pointer is.
const headRow = $('#headRow');
let draggedCol = null;

function clearDropMarks(...classes) {
  for (const th of headRow.querySelectorAll('th')) th.classList.remove(...classes);
}

function dropTarget(e) {
  const th = draggedCol && e.target.closest('th[data-col]');
  if (!th) return null;
  const box = th.getBoundingClientRect();
  return { th, id: th.dataset.col, after: e.clientX > box.left + box.width / 2 };
}

headRow.addEventListener('dragstart', e => {
  const th = e.target.closest('th[data-col]');
  if (!th) return;
  draggedCol = th.dataset.col;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggedCol);
  th.classList.add('is-dragging');
});
headRow.addEventListener('dragover', e => {
  const target = dropTarget(e);
  if (!target) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  clearDropMarks('drop-before', 'drop-after');
  if (target.id !== draggedCol) target.th.classList.add(target.after ? 'drop-after' : 'drop-before');
});
headRow.addEventListener('dragleave', e => {
  if (!headRow.contains(e.relatedTarget)) clearDropMarks('drop-before', 'drop-after');
});
headRow.addEventListener('drop', e => {
  const target = dropTarget(e);
  if (!target) return;
  e.preventDefault();
  const from = draggedCol;
  draggedCol = null; // the re-render removes the dragged header, so its dragend never reaches the row
  moveColumn(from, target.id, target.after);
});
headRow.addEventListener('dragend', () => {
  draggedCol = null;
  clearDropMarks('is-dragging', 'drop-before', 'drop-after');
});

$('#activeChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-clear]');
  if (!chip) return;
  clearField(chip.dataset.clear);
  scheduleLoad({ delay: 0 });
});

$('#headRow').addEventListener('click', e => {
  const btn = e.target.closest('[data-sort]');
  if (!btn) return;
  const key = btn.dataset.sort;
  const ownDir = COLUMNS.find(c => c.key === key).dir;
  const at = state.thenBy.findIndex(s => s.key === key);
  // The first column flips with or without Shift, keeping the others. Shift+click on another adds it after them, then
  // flips it, then takes it out; a plain click sorts by it alone.
  if (key === state.sort) state.dir = flipDir(state.dir);
  else if (!e.shiftKey) Object.assign(state, { sort: key, dir: ownDir, thenBy: [] });
  else if (at < 0) {
    if (state.thenBy.length >= MAX_THEN_SORTS) return toast(`Sắp xếp được tối đa ${MAX_THEN_SORTS + 1} cột cùng lúc`);
    state.thenBy = [...state.thenBy, { key, dir: ownDir }];
  } else if (state.thenBy[at].dir === ownDir) state.thenBy = state.thenBy.map((s, i) => (i === at ? { key, dir: flipDir(ownDir) } : s));
  else state.thenBy = state.thenBy.filter((_, i) => i !== at);
  scheduleLoad({ delay: 0 });
});
// Shift+click would otherwise select the headers' text between the two clicks.
$('#headRow').addEventListener('mousedown', e => {
  if (e.shiftKey && e.target.closest('[data-sort]')) e.preventDefault();
});

bindSignalTable(savedView);
initPlaylists(savedView, {
  pick: id => {
    state.playlist = id;
    scheduleLoad({ delay: 0 });
  },
  reload: () => scheduleLoad({ resetPage: false, delay: 0 }),
});
savedView.addEventListener('click', e => {
  const btn = e.target.closest('[data-sort]');
  if (!btn) return;
  const key = SAVED_SORT_KEYS[btn.dataset.sort];
  if (key === state.sort) state.dir = flipDir(state.dir);
  else[state.sort, state.dir] = [key, 'desc'];
  state.thenBy = [];
  scheduleLoad({ delay: 0 });
});

$('#viewTabs').addEventListener('click', e => {
  const tab = e.target.closest('[data-view]');
  if (!tab) return;
  if (tab.dataset.view === 'favorites' && !signedIn()) toast('Tính năng cần đăng nhập');
  else setView(tab.dataset.view);
});
$('#sharedClose').addEventListener('click', closeShared);
// Game | App, and WeChat on the store switch: the tab stays when the other kind has it, else the list opens; each starts
// on its first page, the places kept being the other kind's.
function switchKind(kind) {
  state.kind = kind;
  places.clear();
  // Into a dedicated section the mobile tabs go, so coming back opens the list; out of it its table goes.
  if (sectionShown()) state.view = 'charts';
  if (!miniShown()) resetMini();
  if (!steamShown()) steamModule?.then(m => { if (!steamShown()) m.resetSteam(); });
  if (!webShown()) webModule?.then(m => { if (!webShown()) m.resetWebGames(); });
  if (!consoleShown()) consoleModule?.then(m => { if (!consoleShown()) m.resetConsole(); });
  if (!trendsShown()) trendsModule?.then(m => { if (!trendsShown()) m.resetTrends(); });
  if (appsShown() && CHART_COLUMNS.has(state.sort)) Object.assign(state, DEFAULT_SORT);
  if (appsShown()) state.thenBy = state.thenBy.filter(s => !CHART_COLUMNS.has(s.key));
  if (appsShown() && GAME_VIEWS.has(state.view)) state.view = 'charts';
  // App nổi bật has launches alone, so a chip for another kind goes.
  if (appsShown()) for (const tag of state.signalTags) if (!APP_GROUPS.has(tag)) state.signalTags.delete(tag);
  // The other kind's rows and counts go at once, rather than staying until the new list comes.
  state.loadedOnce = false;
  $('#signalCount').textContent = '';
  $('#signalsBody').innerHTML = savedView.innerHTML = '<p class="signal-empty">Đang tải dữ liệu…</p>';
  pager.innerHTML = '';
  renderView();
  scheduleLoad({ delay: 0 });
}
for (const radio of document.querySelectorAll('input[name="kind"]')) {
  radio.addEventListener('change', () => {
    // Out of WeChat or Steam through App, both stores are picked.
    if (sectionShown()) {
      $('#f-store-all').checked = true;
      setCategoryOptions();
    }
    switchKind(radio.value);
  });
}
// The store switch sits outside the form it belongs to, so its changes never bubble to the form's listeners.
$('#storeSwitch').addEventListener('change', e => {
  if (SECTION_KINDS.has(e.target.value)) return switchKind(e.target.value);
  setCategoryOptions();
  if (sectionShown()) switchKind('game');
  else scheduleLoad({ delay: 0 });
});
// A third click on a column goes back to the list's own order.
$('#signalsBody').addEventListener('click', e => {
  const btn = e.target.closest('[data-sort]');
  if (!btn) return;
  const key = btn.dataset.sort;
  if (key !== state.signalSort) [state.signalSort, state.signalDir] = [key, 'desc'];
  else if (state.signalDir === 'desc') state.signalDir = 'asc';
  else state.signalSort = null;
  scheduleLoad({ delay: 0 });
});
// A theme on a Game nổi bật or Đã lưu row opens Chủ đề nổi bật at it, as a step of its own in the browser's history.
for (const wrap of [$('#signalsBody'), savedView]) {
  wrap.addEventListener('click', e => {
    const link = e.target.closest('.wave-link');
    if (!link) return;
    history.pushState(null, '', location.href);
    setView('waves');
    pending = { ...pending, wave: Number(link.dataset.wave) };
  });
}
// Back from that step goes to the tab the theme was clicked on, where it was, and Forward to the themes again: the URL
// names the tab. A step that stays on the tab, such as a game's page closing, leaves it be.
addEventListener('popstate', () => {
  const params = new URLSearchParams(location.search);
  const view = params.has('shared') ? 'shared' : params.get('view') ?? 'charts';
  // A shared list closed since, or signing out, took that tab away.
  if (view === 'shared' ? state.shared : view !== 'favorites' || signedIn()) setView(view);
});
$('#signalFilters').addEventListener('click', e => {
  const chip = e.target.closest('[data-tag]');
  if (!chip || chip.disabled) return;
  const { tag } = chip.dataset;
  if (!state.signalTags.delete(tag)) state.signalTags.add(tag);
  scheduleLoad({ delay: 0 });
});

tbody.addEventListener('click', e => {
  // Links and the star act on their own; a click anywhere else on the row opens the game.
  if (e.target.closest('a, button')) return;
  const row = e.target.closest('tr[data-href]');
  if (row) location.hash = row.dataset.href;
});

// Broken store icons are tried again, then fall back to the neutral placeholder background.
tbody.addEventListener('error', e => {
  if (e.target.tagName === 'IMG' && !retryImage(e.target)) e.target.removeAttribute('src');
}, true);

// On-demand chart fetching directly from the outer table (single row or visible page batch).
$('#results').addEventListener('click', async e => {
  const one = e.target.closest('[data-trend-fetch]');
  if (one) {
    const key = one.dataset.trendFetch;
    const idx = key.indexOf(':');
    if (idx < 0) return;
    const store = key.slice(0, idx);
    const id = key.slice(idx + 1);
    one.disabled = true;
    one.setAttribute('aria-busy', 'true');
    try {
      const data = await api(`/api/apps/${store}/${encodeURIComponent(id)}/spy-chart`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      fillMonthly({ store, id }, data);
    } catch (err) {
      toast(err.message);
      one.disabled = false;
      one.removeAttribute('aria-busy');
    } finally {
      refreshCredits();
    }
    return;
  }

  const batch = e.target.closest('[data-trend-batch]');
  if (!batch) return;
  const rows = state.view === 'signals' ? state.signalRows : state.rows;
  const missing = [];
  const seen = new Set();
  for (const r of rows ?? []) {
    for (const l of (r.listings ?? [r])) {
      if (l.store !== 'gp' && l.store !== 'ios') continue;
      if (l.monthly?.months?.length) continue;
      const k = `${l.store}:${l.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      missing.push({ store: l.store, id: l.id });
    }
  }
  if (!missing.length) {
    toast('Các game đang hiển thị đã có biểu đồ');
    return;
  }
  batch.disabled = true;
  batch.setAttribute('aria-busy', 'true');
  // Every game on the page, 30 a request (the server's cap), each chunk drawn as soon as it lands.
  let filled = 0;
  const errors = [];
  try {
    for (let i = 0; i < missing.length; i += 30) {
      toast(`Đang tải biểu đồ ${Math.min(i + 30, missing.length)}/${missing.length}…`);
      const res = await api('/api/apps/batch-monthly', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: missing.slice(i, i + 30) }),
      });
      for (const item of res.rows ?? []) fillMonthly(item, item.monthly);
      filled += (res.rows ?? []).length;
      errors.push(...(res.errors ?? []));
      if (res.errors?.some(m => /402|403/.test(m))) break;
    }
    toast(`Đã tải biểu đồ cho ${filled}/${missing.length} game`);
    if (errors.length) toast(`Có ${errors.length} lỗi: ${errors[0]}`);
  } catch (err) {
    toast(err.message);
  } finally {
    batch.disabled = false;
    batch.removeAttribute('aria-busy');
    refreshCredits();
  }
});

function goToPage(page) {
  state.page = page;
  scheduleLoad({ resetPage: false, delay: 0 });
  tableWrap.scrollTop = 0;
}

onPageChange(pager, goToPage);

// The Mới chips are the owner's alone; disabled, they stay out of FormData and so out of the URL (renderView shows them).
for (const box of freshBoxes) box.disabled = !isOwner;

$('#filtersToggle').addEventListener('click', e => {
  const open = $('#filters').classList.toggle('is-open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});

// The Đã lưu tab turned on or off by signing in or out. Signing out while looking at the saved games goes back to the
// ranking.
function accountChanged(what) {
  // A playlist made, renamed or removed, or a game moved: its buttons and counts are drawn again.
  if (what === 'playlists' && state.view === 'favorites') scheduleLoad({ resetPage: false, delay: 0 });
  if (what !== 'user') return;
  if (state.view === 'favorites' && !signedIn()) setView('charts');
  else renderView();
}

// ---------- boot ----------

async function boot() {
  initCredits();
  initCreditLog();
  initTelegram();
  initVisitors();
  initAdminTools();
  Object.assign(state, loadColumns());
  state.shared = loadShared();
  renderHead();
  tbody.innerHTML = skeletonRows();
  try {
    // Without accounts the page still works: stars and tabs just stay hidden (see accountsReady).
    await Promise.all([loadMeta(), initAccount({ kind: () => state.kind }).catch(err => console.error('Accounts unavailable:', err.message))]);
  } catch (err) {
    renderError(err.message);
    return;
  }
  accountChanged();
  onAccountChange(accountChanged);
  const params = new URLSearchParams(location.search);
  applyParamsToForm(params);
  initSlidingIndicators();
  initDrawer(() => state.meta, refresh, fillSensorTower, fillMonthly);
  initSync(() => state.meta, refresh);
  initFind(refresh);
  enableSpySearch(!!state.meta?.spy?.search);
  initMinigames(() => scheduleLoad({ delay: 0 }));
  // Deep-linked Steam / Web Game / Console drawers load their module on demand from any view.
  const openSectionHash = () => {
    if (location.hash.startsWith('#steam=')) steamUi();
    else if (location.hash.startsWith('#web=')) webUi();
    else if (location.hash.startsWith('#console=')) consoleUi();
  };
  openSectionHash();
  window.addEventListener('hashchange', openSectionHash);
  load();
}

boot();
