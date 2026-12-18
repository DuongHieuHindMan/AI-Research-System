// Shared helpers: escaping, icons, formatting, API calls, toast.



export const $ = (sel, root = document) => root.querySelector(sel);



// Who the page is for, which the server writes into index.html (roleOf in server.js): 'owner' on this machine or the

// owner's account, 'admin' for an account the owner ticked, 'user' for everyone else. The server checks it again on

// every request, so hiding a button is never the protection.

export const role = document.documentElement.dataset.role ?? 'user';



// The owner's page can show itself the way a visitor sees it (the Telegram card pictures set the flag, panel-shot.js),

// kept for the tab only: a new tab is back to the full view. The User View switch under the table went 26/10/2026.

const PREVIEW_KEY = 'sm.previewDomain';

export const previewingDomain = role === 'owner' && (() => {

  try {

    return sessionStorage.getItem(PREVIEW_KEY) === '1';

  } catch {

    return false;

  }

})();



// Outside the preview the owner gets everything: the sync, the credit balance, Admin Tools, pairing, deleting a game.

export const isOwner = role === 'owner' && !previewingDomain;

// An admin also gets what spends credits on adding games (05/10/2026): the game search, + Theo dõi and the button

// buying a game's 12-month chart.

export const isAdmin = isOwner || role === 'admin';



const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ESC[c]);



// Only https URLs from the stores are rendered as links or images.

export const safeUrl = url => (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('/')) ? url : '');



// Lucide icon paths (stroke icons, 24px grid).

const ICONS = {

  sort: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',

  up: '<path d="m18 15-6-6-6 6"/>',

  down: '<path d="m6 9 6 6 6-6"/>',

  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',

  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',

  left: '<path d="m15 18-6-6 6-6"/>',

  right: '<path d="m9 18 6-6-6-6"/>',

  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',

  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',

  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',

  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',

  check: '<path d="M20 6 9 17l-5-5"/>',

  minus: '<path d="M5 12h14"/>',

  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',

  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',

  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',

  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',

  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',

  play: '<path d="m6 3 14 9-14 9z"/>',

  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',

  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',

  logout: '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',

  chartAdd: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m7 16 4-4 3 3 4-4"/><path d="M18 2v6"/><path d="M15 5h6"/>',

  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',

  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',

};

export const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${ICONS[name]}</svg>`;



// Square button copying the game's detail link on the public domain, the link to send someone. cls sizes it.

export const domainLink = (store, id, cls = 'domain-link') =>

  `<button type="button" class="icon-btn ${cls}" data-copy="${esc(location.origin)}/#app=${store}:${encodeURIComponent(id)}" title="Copy link Gplay Research" aria-label="Copy link Gplay Research">${icon('link')}</button>`;



// Button copying the game's name, beside the name in the tables and in the detail panel.

export const copyName = title =>

  `<button type="button" class="icon-btn copy-name" data-copy="${esc(title)}" data-copy-said="Tên game đã được copy vào clipboard" title="Copy tên game" aria-label="Copy tên game">${icon('copy')}</button>`;



// Every button carrying data-copy, in a table or a dialog, puts its text on the clipboard and says so.

document.addEventListener('click', e => {

  const btn = e.target.closest('[data-copy]');

  if (!btn) return;

  const said = btn.dataset.copySaid ?? 'Đã copy link';

  copyText(btn.dataset.copy, btn).then(() => toast(said), () => toast('Không copy được'));

});



// The Clipboard API exists only on https and localhost; over the LAN (plain http) navigator.clipboard is undefined, so
// the text is copied the old way: selected in a hidden textarea. The textarea goes beside the button, because an open
// modal dialog (a game's page) makes everything outside it inert, where nothing can be selected.

export function copyText(text, near = document.body) {

  if (window.isSecureContext && navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).catch(() => legacyCopy(text, near));

  return legacyCopy(text, near);

}



function legacyCopy(text, near) {

  const host = near.closest?.('dialog[open]') ?? document.body;

  const ta = document.createElement('textarea');

  ta.value = text;

  ta.setAttribute('readonly', '');

  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';

  host.append(ta);

  ta.select();

  let ok = false;

  try { ok = document.execCommand('copy'); } catch { ok = false; }

  ta.remove();

  near.focus?.({ preventScroll: true });

  return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));

}



// ---------- numbers & dates ----------



const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const fullFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });



export const NIL = '<span class="nil" aria-label="Không có dữ liệu">—</span>';



export const compact = n => (n == null ? NIL : esc(compactFmt.format(n)));

export const full = n => (n == null ? NIL : esc(fullFmt.format(n)));

export const yesNo = v => (v == null ? NIL : v ? 'Có' : 'Không');



// A value estimated from the lifetime average is prefixed with "~" and explained in a tooltip.

export function metric(n, method) {

  if (n == null) return NIL;

  const value = compactFmt.format(n);

  const exact = fullFmt.format(n);

  if (method === 'lifetime') {

    return `<span class="approx" title="${esc(exact)}, trung bình từ ngày phát hành">~${esc(value)}</span>`;

  }

  if (method === 'spy') {

    return `<span title="${esc(exact)}, số đo thực tế">${esc(value)}</span>`;

  }

  return `<span title="${esc(exact)}">${esc(value)}</span>`;

}



// Paid figures are estimates rounded to a step, so they are shown compact with the full number on hover. A 0 is a

// figure the source has none for, shown as missing (the user asked, 28/09/2026).

export const money = n => (!n ? NIL : `<span title="$${esc(fullFmt.format(n))}">$${esc(compactFmt.format(n))}</span>`);



export const today = () => new Date().toLocaleDateString('en-CA');



export function daysSince(day) {

  if (!day) return null;

  return Math.round((Date.parse(today()) - Date.parse(day)) / 86_400_000);

}



// A date with how long ago it was underneath, for table cells.

export const dateCell = day => (day ? `${esc(day)}<span class="age">${esc(relativeAge(day))}</span>` : NIL);



export function relativeAge(day) {

  const d = daysSince(day);

  if (d == null) return '';

  if (d < 0) return 'sắp ra mắt';

  if (d === 0) return 'hôm nay';

  if (d < 45) return `${d} ngày trước`;

  if (d < 365) return `${Math.round(d / 30)} tháng trước`;

  return `${(d / 365).toFixed(d < 3650 ? 1 : 0)} năm trước`;

}



// A store this list does not know (a platform added later) keeps its id and a generic logo instead of undefined.
const withFallback = (map, fallback) => new Proxy(map, { get: (t, k) => (k in t || typeof k !== 'string' ? t[k] : fallback(k)) });

export const STORE_NAME = withFallback({
  gp: 'Google Play',
  ios: 'App Store',
  wx: 'WeChat',
  dy: 'Douyin',
  steam: 'Steam',
  web: 'Web Game',
  ps: 'PlayStation',
  xbox: 'Xbox',
  nintendo: 'Nintendo Switch',
  console: 'Console',
}, k => k);



export const COUNTRY_NAMES = {

  all: 'Tất cả quốc gia', us: 'Mỹ', gb: 'Anh', jp: 'Nhật Bản', kr: 'Hàn Quốc', cn: 'Trung Quốc', de: 'Đức', fr: 'Pháp',

  ca: 'Canada', au: 'Úc', br: 'Brazil', in: 'Ấn Độ', id: 'Indonesia', vn: 'Việt Nam', th: 'Thái Lan', mx: 'Mexico',

  tr: 'Thổ Nhĩ Kỳ', ph: 'Philippines', tw: 'Đài Loan', ru: 'Nga', es: 'Tây Ban Nha', it: 'Ý', nl: 'Hà Lan', se: 'Thụy Điển',

  sg: 'Singapore', my: 'Malaysia', hk: 'Hong Kong', sa: 'Ả Rập Xê Út', ae: 'UAE', pl: 'Ba Lan', ar: 'Argentina', eg: 'Ai Cập',

};

export const countryLabel = code => (code === 'all' ? COUNTRY_NAMES.all : `${code.toUpperCase()} · ${COUNTRY_NAMES[code] ?? ''}`.replace(/ · $/, ''));

// Flag images rather than emoji, which Windows does not draw as flags.

export const flagUrl = code => `https://cdn.jsdelivr.net/npm/flag-icons@7.5.0/flags/4x3/${encodeURIComponent(String(code).toLowerCase())}.svg`;

export const STORE_LOGO = withFallback({
  gp: '/img/googleplay.svg',
  ios: '/img/appstore.svg',
  wx: '/img/wechat.svg',
  dy: '/img/douyin.svg',
  steam: '/img/steam.svg',
  web: '/img/webgame.svg',
  ps: '/img/playstation.svg',
  xbox: '/img/xbox.svg',
  nintendo: '/img/nintendo.svg',
  console: '/img/console.svg',
}, () => '/img/webgame.svg');

export const storeBadge = store =>

  `<span class="badge badge-${store}"><img class="badge-logo" src="${STORE_LOGO[store]}" alt="" width="12" height="12">${STORE_NAME[store]}</span>`;



// Places a popover menu under its button (popovers render in the top layer, so fixed coordinates work).

// Width first: it decides how the menu's own text wraps, so measuring the height before setting it

// reads a shorter menu than the one that ends up on screen, and a long list then runs off the bottom.

export function positionMenu(menu, anchor) {

  const box = anchor.getBoundingClientRect();

  menu.style.left = `${box.left}px`;

  menu.style.width = `${box.width}px`;

  menu.style.top = `${Math.min(box.bottom + 4, Math.max(8, window.innerHeight - menu.offsetHeight - 8))}px`;

}



// Resizes store CDN icons so the table does not download 512px artwork.

export function iconUrl(url, size) {

  const safe = safeUrl(url);

  if (!safe) return '';

  // Google Play icons come through this server, which keeps a copy: Google refuses (429) a browser loading many at once.

  // Any stored size suffix (most carry =h300) gives way to the shown size: 48, 72 or 160, the only ones it serves.

  const google = /^https:\/\/(lh3|play-lh)\.googleusercontent\.com\/([\w-]+)(=[\w-]*)?$/.exec(safe);

  if (google) return `/icon/${google[1]}/${google[2]}/${size}.png`;

  if (safe.includes('googleusercontent.com')) return `${safe.replace(/=[\w-]*$/, '')}=s${size}`;

  return safe.replace(/\/\d+x\d+bb\.(png|jpg|jpeg|webp)$/, `/${size}x${size}bb.$1`);

}



// Google Play's image host turns some requests away (429) for a few seconds when many images load at once. Loads a

// failed image again after 1, 2, 4, 8, then 16 seconds; false once those tries are used up. Setting the same src reloads it.

const imageTries = new WeakMap();

export function retryImage(img) {

  const src = img.src;

  const last = imageTries.get(img);

  const tries = last?.src === src ? last.tries : 0;

  if (!src || tries >= 5) return false;

  imageTries.set(img, { src, tries: tries + 1 });

  setTimeout(() => {

    if (img.src === src) img.src = src;

  }, 1000 * 2 ** tries);

  return true;

}



// ---------- re-rendering and paging ----------



// Re-rendering replaces buttons, so move keyboard focus to the equivalent new control.

export function rerender(container, html, focusAttr) {

  const active = document.activeElement;

  const key = container.contains(active) ? active.getAttribute(focusAttr) : null;

  container.innerHTML = html;

  if (key != null) container.querySelector(`[${focusAttr}="${CSS.escape(key)}"]:not(:disabled)`)?.focus();

}



/** The inside of a `.pager` under a table: where the `count` rows shown sit in the total, and the page controls. */

export function pagerHtml({ total, page, pageSize, count }) {

  const pages = Math.max(1, Math.ceil(total / pageSize));

  const first = (page - 1) * pageSize + 1;

  const last = first + count - 1;

  return `

    <span>Hiển thị ${first.toLocaleString('en-US')}–${last.toLocaleString('en-US')} trong ${total.toLocaleString('en-US')}</span>

    <div class="pager-buttons">

      <button type="button" class="btn btn-secondary" data-page="${page - 1}" data-nav="prev" ${page <= 1 ? 'disabled' : ''} aria-label="Trang trước">${icon('left')}</button>

      <span class="pager-jump">Trang <input type="text" inputmode="numeric" class="pager-page" data-nav="page" data-pages="${pages}" data-current="${page}" value="${page}" aria-label="Đến trang" autocomplete="off"> / ${pages}</span>

      <button type="button" class="btn btn-secondary" data-page="${page + 1}" data-nav="next" ${page >= pages ? 'disabled' : ''} aria-label="Trang sau">${icon('right')}</button>

    </div>`;

}



/**

 * Calls onPage(page, control) when a pager inside `container` asks for another page: a button, or Enter in the page

 * box. The box takes digits only, and a number outside the range, or none, snaps back into it.

 */

export function onPageChange(container, onPage) {

  // A new page starts at the top: the window, the pager's ancestors and the table wrapper beside it.
  const toTop = () => {
    for (const el of [...container.parentElement.querySelectorAll('*'), ...ancestors(container)]) if (el.scrollTop) el.scrollTop = 0;
    scrollTo({ top: 0 });
  };
  const go = (page, el) => { onPage(page, el); toTop(); };

  container.addEventListener('click', e => {

    const btn = e.target.closest('[data-page]');

    if (btn && !btn.disabled) go(Number(btn.dataset.page), btn);

  });

  container.addEventListener('input', e => {

    const box = e.target.closest('[data-nav="page"]');

    if (box) box.value = box.value.replace(/\D+/g, '');

  });

  container.addEventListener('keydown', e => {

    const box = e.target.closest('[data-nav="page"]');

    if (!box || e.key !== 'Enter') return;

    const page = Math.min(Math.max(Number(box.value) || 1, 1), Number(box.dataset.pages));

    box.value = page;

    if (page !== Number(box.dataset.current)) go(page, box);

  });

}

function* ancestors(el) { for (let p = el.parentElement; p; p = p.parentElement) yield p; }



// ---------- API ----------



export async function api(path, options) {

  const res = await fetch(path, options);

  const body = await res.json().catch(() => ({}));

  if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status });

  return body;

}



// ---------- toast ----------



let toastTimer;

export function toast(message) {

  const el = $('#toast');

  // An open dialog (a game's page) covers the rest of the page with its backdrop, so the toast joins it there, the way

  // the save menu does; the next one outside a dialog takes it back.

  const host = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;

  if (el.parentElement !== host) host.append(el);

  el.textContent = message;

  el.classList.add('is-visible');

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2000);

}

// ---------- sliding tab / segmented indicators ----------

const indicatorSyncers = [];

function activeIndicatorTarget(box) {
  if (box.classList.contains('segmented')) {
    const checked = box.querySelector('input:checked');
    const label = checked?.nextElementSibling;
    return label?.tagName === 'LABEL' ? label : null;
  }
  const active = box.querySelector('[aria-pressed="true"]');
  if (!active) return null;
  return active.closest('.view-shared') ?? active;
}

export function initSlidingIndicators(root = document) {
  for (const box of root.querySelectorAll('.segmented, .view-tabs')) {
    if (box.dataset.indicatorInit) continue;
    box.dataset.indicatorInit = '1';
    const indicator = document.createElement('span');
    indicator.className = 'seg-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    box.prepend(indicator);
    box.classList.add('has-indicator');

    let placed = false;
    let lastTarget = null;
    let readyRaf = 0;

    const sync = ({ instant = false } = {}) => {
      const target = activeIndicatorTarget(box);
      const boxRect = box.getBoundingClientRect();
      if (!target || boxRect.width === 0 || boxRect.height === 0) {
        indicator.style.opacity = '0';
        indicator.classList.remove('is-ready');
        placed = false;
        lastTarget = null;
        return;
      }
      const targetRect = target.getBoundingClientRect();
      if (targetRect.width === 0 || targetRect.height === 0) {
        indicator.style.opacity = '0';
        indicator.classList.remove('is-ready');
        placed = false;
        lastTarget = null;
        return;
      }
      const snap = instant || !placed;
      if (snap) {
        cancelAnimationFrame(readyRaf);
        indicator.classList.remove('is-ready');
      }
      const x = targetRect.left - boxRect.left - box.clientLeft;
      const y = targetRect.top - boxRect.top - box.clientTop;
      indicator.style.width = `${targetRect.width}px`;
      indicator.style.height = `${targetRect.height}px`;
      indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      indicator.style.opacity = '1';
      placed = true;
      lastTarget = target;
      if (snap) {
        readyRaf = requestAnimationFrame(() => {
          readyRaf = requestAnimationFrame(() => {
            if (placed) indicator.classList.add('is-ready');
          });
        });
      }
    };

    indicatorSyncers.push(sync);
    if (box.classList.contains('segmented')) {
      box.addEventListener('change', () => sync());
    } else {
      new MutationObserver(() => sync()).observe(box, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed', 'hidden'],
        childList: true,
        characterData: true,
      });
    }
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => sync({ instant: activeIndicatorTarget(box) === lastTarget })).observe(box);
    }
    sync({ instant: true });
  }
}

export function syncSlidingIndicators() {
  for (const sync of indicatorSyncers) sync();
}


