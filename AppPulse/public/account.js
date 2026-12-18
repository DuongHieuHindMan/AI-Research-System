// Sign-in with Google and the games a signed-in person saves. Every star button, in the table or the detail panel,

// goes through here, so all copies of a game's star change together.

import { $, api, copyText, esc, icon, role, safeUrl, toast } from './ui.js';



// `playlists` are the signed-in person's own, { id, name, kind }, of both kinds, without the default one.

const account = { clientId: null, role: null, user: null, favorites: new Set(), playlists: [] };

// The Game | App switch the page is on (initAccount): its playlists are the ones a save can go to and a new one joins.

let pageKind = () => 'game';

const kindPlaylists = () => account.playlists.filter(p => p.kind === pageKind());

// Told 'user' when someone signs in or out, 'favorites' when a star changes, 'playlists' when a playlist or a game in

// one does.

const listeners = [];

// The game whose star was clicked while signed out, saved as soon as sign-in completes.

let pendingKeys = null;

let google = null;



// False until /api/me answers, and for good when it cannot: a server still running code from before accounts existed

// serves the new page but has no such endpoint, so stars and tabs stay hidden rather than broken.

export const accountsReady = () => account.clientId != null;

export const signedIn = () => !!account.user;

export const onAccountChange = fn => listeners.push(fn);

const notify = what => listeners.forEach(fn => fn(what));

// The playlist every save lands in first. It has no id, and it cannot be renamed or removed.

export const DEFAULT_PLAYLIST = 'Mặc định';



/**

 * Makes, renames or removes one of the person's playlists, puts those of the page's kind in order, or moves saved

 * listings to one (see editPlaylists in server.js).

 * @param {{ action: 'create'|'rename'|'delete'|'order'|'move', id?: number, name?: string, ids?: number[], keys?: string[], playlist?: number|null }} body

 */

export async function editPlaylists(body) {

  const res = await postJson('/api/playlists', { ...body, kind: pageKind() });

  account.playlists = res.playlists;

  notify('playlists');

  return res;

}



const postJson = (path, body) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });



/**

 * The star that saves a game. `cls` adds the look of where it sits. `also` holds the game's other store listings (a

 * signals row shows both stores as one game, the detail panel knows the sibling): the star is lit when any of them is

 * saved, so a game saved on one store reads as saved wherever both stores are shown as one.

 */

export function favoriteButton(store, id, cls = '', also = []) {

  if (!accountsReady()) return '';

  const key = `${store}:${id}`;

  const keys = [key, ...also.map(l => `${l.store}:${l.id}`).filter(k => k !== key)];

  const on = keys.some(k => account.favorites.has(k));

  return `<button type="button" class="favorite-btn ${cls}" data-favorite="${esc(key)}"${keys.length > 1 ? ` data-favorite-all="${esc(keys.join(' '))}"` : ''} aria-pressed="${on}" aria-label="Lưu game" title="${on ? 'Bỏ lưu' : 'Lưu game'}">${icon('star')}</button>`;

}



// The listings one star stands for, the one it saves first.

const starKeys = btn => (btn.dataset.favoriteAll ? btn.dataset.favoriteAll.split(' ') : [btn.dataset.favorite]);



function paintStars() {

  for (const btn of document.querySelectorAll('[data-favorite]')) {

    const on = starKeys(btn).some(k => account.favorites.has(k));

    btn.setAttribute('aria-pressed', String(on));

    btn.title = on ? 'Bỏ lưu' : 'Lưu game';

  }

}



function setAccount({ clientId, role: newRole, user, favorites, playlists }) {

  account.clientId = clientId;

  account.role = newRole;

  account.user = user;

  account.favorites = new Set(favorites);

  account.playlists = playlists;

  paintStars();

  renderHeader();

  notify('user');

}



// `star` is the button clicked, which the playlist menu opens under; none for a save made on signing in.

async function toggleFavorite(keys, star) {

  if (!account.user) {

    pendingKeys = keys;

    openSignIn();

    return;

  }

  const saved = !keys.some(k => account.favorites.has(k));

  // Saving takes the listing the star sits on; unsaving clears every listing of the game, or the star would stay lit.

  const changing = saved ? [keys[0]] : keys.filter(k => account.favorites.has(k));

  const setLocal = on => {

    for (const key of changing) {

      if (on) account.favorites.add(key);

      else account.favorites.delete(key);

    }

    paintStars();

    notify('favorites');

  };

  setLocal(saved);

  const request = Promise.all(changing.map(key => {

    const split = key.indexOf(':');

    return postJson('/api/favorites', { store: key.slice(0, split), id: key.slice(split + 1), saved });

  }));

  // With no playlist but the default one there is nowhere to move the game to, so the menu stays away until the

  // person has made one on the Đã lưu tab (the studio's choice, 21/09/2026).

  if (saved && star && kindPlaylists().length) openSaveMenu(star, keys, request);

  try {

    await request;

  } catch (err) {

    if (saveMenu.matches(':popover-open')) saveMenu.hidePopover();

    setLocal(!saved);

    toast(err.message);

    // A session that ran out on the server signs the page out too.

    api('/api/me').then(setAccount, () => {});

  }

}



// ---------- the playlist a game just saved goes to ----------



const saveMenu = $('#saveMenu');

// The game the menu is open for: its listings, and the request saving it.

let menuFor = null;



// Every save lands in the default playlist, ticked in the menu under the star; picking another one, or making one,

// moves the game there. Its X, a click elsewhere, Esc or a scroll closes the menu and leaves it where it is.

function openSaveMenu(star, keys, saving) {

  menuFor = { keys, saving };

  saveMenu.innerHTML = `<div class="save-menu-head"><p class="save-menu-title">Lưu vào</p>

    <button type="button" class="icon-btn save-menu-close" popovertarget="saveMenu" popovertargetaction="hide" aria-label="Đóng" title="Đóng">${icon('x')}</button></div>

    ${[{ id: null, name: DEFAULT_PLAYLIST }, ...kindPlaylists()].map(p => `<button type="button" class="save-menu-item" data-playlist="${p.id ?? ''}" aria-pressed="${p.id === null}">${icon('check')}<span>${esc(p.name)}</span></button>`).join('')}

    <form class="save-menu-new"><input name="name" maxlength="60" placeholder="Playlist mới" aria-label="Tên playlist mới" autocomplete="off"><button type="submit" class="btn btn-secondary btn-square" aria-label="Tạo playlist" title="Tạo playlist">${icon('plus')}</button></form>`;

  // Outside an open modal (the game's page) everything is inert, a popover too, so the menu joins it there.

  (star.closest('dialog[open]') ?? document.body).append(saveMenu);

  saveMenu.showPopover();

  const at = star.getBoundingClientRect();

  const { width, height } = saveMenu.getBoundingClientRect();

  saveMenu.style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8))}px`;

  saveMenu.style.top = `${at.bottom + 4 + height > innerHeight ? Math.max(8, at.top - height - 4) : at.bottom + 4}px`;

}



async function moveSaved(playlist, name) {

  const { keys, saving } = menuFor;

  saveMenu.hidePopover();

  try {

    await saving;

  } catch {

    return; // toggleFavorite has said why

  }

  try {

    await editPlaylists({ action: 'move', keys, playlist });

    toast(`Đã lưu vào ${name}`);

  } catch (err) {

    toast(err.message);

  }

}



function initSaveMenu() {

  saveMenu.addEventListener('click', e => {

    const item = e.target.closest('[data-playlist]');

    if (!item) return;

    if (item.dataset.playlist) moveSaved(Number(item.dataset.playlist), item.textContent.trim());

    else saveMenu.hidePopover();

  });

  saveMenu.addEventListener('submit', async e => {

    e.preventDefault();

    const name = e.target.elements.name.value.trim();

    if (!name) return;

    try {

      const { id } = await editPlaylists({ action: 'create', name });

      await moveSaved(id, name);

    } catch (err) {

      toast(err.message);

    }

  });

  document.addEventListener('scroll', e => {

    if (saveMenu.matches(':popover-open') && !saveMenu.contains(e.target)) saveMenu.hidePopover();

  }, { capture: true, passive: true });

}



// ---------- Google button ----------



// Google's script is loaded only when a button has to be drawn, so signed-in visitors never fetch it.

function loadGoogle() {

  google ??= new Promise((resolve, reject) => {

    const script = document.createElement('script');

    script.src = 'https://accounts.google.com/gsi/client';

    script.async = true;

    script.onload = () => {

      window.google.accounts.id.initialize({ client_id: account.clientId, callback: onCredential });

      resolve(window.google.accounts.id);

    };

    script.onerror = () => {

      google = null;

      reject(new Error('Không tải được nút đăng nhập Google. Kiểm tra mạng hoặc trình chặn quảng cáo rồi thử lại.'));

    };

    document.head.append(script);

  });

  return google;

}



const drawGoogleButton = async (el, options) =>

  (await loadGoogle()).renderButton(el, { theme: 'filled_black', shape: 'pill', locale: 'vi', ...options });



async function onCredential({ credential }) {

  try {

    setAccount(await postJson('/api/auth/google', { credential }));

  } catch (err) {

    if ($('#signInDialog').open) showSignInError(err.message);

    else toast(err.message);

    return;

  }

  const keys = pendingKeys;

  pendingKeys = null;

  $('#signInDialog').close();

  toast(keys ? 'Đã đăng nhập và lưu game' : 'Đã đăng nhập');

  if (keys && !keys.some(k => account.favorites.has(k))) await toggleFavorite(keys);

  reloadForRole();

}



// Signing in or out as the owner or an admin changes which tools the page holds, which it drew once on loading.

function reloadForRole() {

  if (account.role && account.role !== role) location.reload();

}



// ---------- header and dialog ----------



function renderHeader() {

  const box = $('#account');

  const { user } = account;

  if (!user) {

    box.innerHTML = '<div class="account-google"></div>';

    drawGoogleButton(box.firstElementChild, { size: 'medium', text: 'signin' }).catch(() => {});

    return;

  }

  // Picture and a square button only: on this machine the header also holds the game search, and any text here

  // pushes into the AppTNT title. Who is signed in shows on hover.

  const picture = safeUrl(user.picture);

  const who = esc(user.name ? `${user.name} · ${user.email}` : user.email);

  box.innerHTML = `${picture ? `<img class="account-avatar" src="${esc(picture)}" alt="" title="${who}" width="28" height="28" referrerpolicy="no-referrer">` : ''}

    <button type="button" class="btn btn-secondary btn-square" data-sign-out title="Đăng xuất (${who})" aria-label="Đăng xuất">${icon('logout')}</button>`;

}



function showSignInError(message) {

  $('#signInError').textContent = message;

  $('#signInError').hidden = false;

}



function openSignIn() {

  $('#signInError').hidden = true;

  const slot = $('#signInButton');

  slot.replaceChildren();

  $('#signInDialog').showModal();

  drawGoogleButton(slot, { size: 'large', text: 'signin_with', width: 280 }).catch(err => showSignInError(err.message));

}



async function signOut() {

  try {

    setAccount(await postJson('/api/auth/logout', {}));

    // Through the domain the site is for signed-in, allowed accounts only (02/12/2026): the server now has the sign-in page.

    if (location.hostname !== 'localhost') return location.reload();

    toast('Đã đăng xuất');

    reloadForRole();

  } catch (err) {

    toast(err.message);

  }

}



// ---------- sharing the saved games ----------



// Always the public domain: a link copied on this machine would otherwise be a localhost address.

const shareUrl = token => `${location.origin}/?shared=${encodeURIComponent(token)}`;



// The button says what it just did for a moment; a toast would sit under the dialog's backdrop.

const flashTimers = new WeakMap();

function flash(btn, text) {

  btn.dataset.label ??= btn.textContent;

  btn.textContent = text;

  clearTimeout(flashTimers.get(btn));

  flashTimers.set(btn, setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000));

}



async function loadShareLink(renew) {

  const error = $('#shareError');

  error.hidden = true;

  $('#shareRenew').disabled = $('#shareCopy').disabled = true;

  try {

    $('#shareLink').value = shareUrl((await postJson('/api/share', { renew })).token);

    if (renew) flash($('#shareRenew'), 'Đã đổi link');

  } catch (err) {

    error.textContent = err.message;

    error.hidden = false;

  }

  $('#shareRenew').disabled = false;

  $('#shareCopy').disabled = !$('#shareLink').value;

}



function openShare() {

  $('#shareLink').value = '';

  $('#shareDialog').showModal();

  loadShareLink(false);

}



function copyShareLink() {

  const link = $('#shareLink');

  copyText(link.value, $('#shareCopy')).then(() => flash($('#shareCopy'), 'Đã copy'), () => {

    link.select();

    flash($('#shareCopy'), 'Không copy được');

  });

}



/** @param {{ kind: () => 'game'|'app' }} page  the Game | App switch the page is on */

export async function initAccount({ kind }) {

  pageKind = kind;

  initSaveMenu();

  $('#shareOpen').addEventListener('click', openShare);

  $('#shareRenew').addEventListener('click', () => loadShareLink(true));

  $('#shareCopy').addEventListener('click', copyShareLink);

  $('#shareDialog').addEventListener('click', e => {

    if (e.target === $('#shareDialog')) $('#shareDialog').close();

  });

  document.addEventListener('click', e => {

    const star = e.target.closest('[data-favorite]');

    if (star) toggleFavorite(starKeys(star), star);

    else if (e.target.closest('[data-sign-out]')) signOut();

  });

  const dialog = $('#signInDialog');

  $('#signInClose').addEventListener('click', () => dialog.close());

  dialog.addEventListener('click', e => {

    if (e.target === dialog) dialog.close();

  });

  // Closing without signing in forgets the star that opened it.

  dialog.addEventListener('close', () => {

    if (!account.user) pendingKeys = null;

  });

  setAccount(await api('/api/me'));

  finishTelegramLink();

  listeners.push(what => what === 'user' && finishTelegramLink());

}



// #link=<code> from the bot's /link: a signed-in admin's Telegram chat is tied to this account. Signed out, the link

// waits in the address bar until sign-in.

async function finishTelegramLink() {

  const code = location.hash.match(/^#link=([\w-]+)$/)?.[1];

  if (!code) return;

  if (!account.user) {

    toast('Đăng nhập rồi liên kết Telegram sẽ tự hoàn tất');

    return;

  }

  history.replaceState(null, '', location.pathname + location.search);

  try {

    await postJson('/api/telegram/link', { code });

    toast('Đã liên kết Telegram với tài khoản này');

  } catch (err) {

    toast(err.message);

  }

}

