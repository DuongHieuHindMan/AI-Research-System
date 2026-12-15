// The Đã lưu tab's playlists: a button each over the table, the default one first, with how many games each holds. On
// the person's own list the picked playlist of theirs can be renamed or removed (its games go back to the default one),
// a new one made, their playlists dragged into another order, and a row dragged onto another playlist's button moves the
// game there. A shared list shows its
// owner's playlists, to look through only.
import { $, esc, icon, toast } from './ui.js';
import { DEFAULT_PLAYLIST, editPlaylists } from './account.js';

const bar = $('#playlistBar');
// What a dragged row carries: the game's listings, "store:id" apart by spaces, as its star holds them.
const DRAG_TYPE = 'application/x-apppulse-game';
// What a playlist dragged along the row carries: its id.
const PLAYLIST_TYPE = 'application/x-apppulse-playlist';

/**
 * @param {{ id: number|null, name: string|null, count: number }[]} playlists  the default one first
 * @param {number|null} current  the playlist shown
 * @param {boolean} own  the signed-in person's list, which they can change
 */
export function renderPlaylists(playlists, current, own) {
  bar.innerHTML = playlists.map(p => {
    const name = p.name ?? DEFAULT_PLAYLIST;
    // Their own playlists can be dragged to another place in the row; the default one stays first.
    const drag = own && p.id !== null ? ` draggable="true" data-order="${p.id}"` : '';
    const chip = attrs => `<button type="button" class="chip" data-playlist="${p.id ?? ''}" data-name="${esc(name)}" aria-pressed="${p.id === current}"${attrs}>${esc(name)}<span class="view-count">(${p.count})</span></button>`;
    if (!own || p.id === null || p.id !== current) return chip(drag);
    return `<span class="playlist-picked"${drag}>${chip('')}<button type="button" class="playlist-action" data-rename="${p.id}" aria-label="Đổi tên playlist" title="Đổi tên">${icon('pencil')}</button><button type="button" class="playlist-action" data-delete="${p.id}" aria-label="Xoá playlist" title="Xoá playlist">${icon('x')}</button></span>`;
  }).join('') + (own ? `<button type="button" class="chip chip-more" data-create>${icon('plus')}Tạo playlist</button>` : '');
}

// A name typed where the button was: Enter or leaving the box keeps it; Esc, or a box left empty or unchanged, puts the
// button back.
function askName(target, value, save) {
  const input = Object.assign(document.createElement('input'), { value, maxLength: 60, className: 'playlist-name', placeholder: 'Tên playlist' });
  input.setAttribute('aria-label', 'Tên playlist');
  target.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = keep => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (keep && name && name !== value) save(name);
    else input.replaceWith(target);
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

/**
 * @param {HTMLElement} rows  the box the saved games' table is drawn in; its draggable rows can be dropped on a playlist
 * @param {{ pick: (id: number|null) => void, reload: () => void }} on  a playlist picked; the list to be drawn again
 */
export function initPlaylists(rows, on) {
  // A change reloads the list through account.js' 'playlists' notice; a failed one puts the bar back as it was.
  const edit = (body, after) => editPlaylists(body).then(after, err => {
    toast(err.message);
    on.reload();
  });
  bar.addEventListener('click', e => {
    const chip = e.target.closest('[data-playlist]');
    if (chip) return on.pick(Number(chip.dataset.playlist) || null);
    const create = e.target.closest('[data-create]');
    if (create) return askName(create, '', name => edit({ action: 'create', name }));
    const rename = e.target.closest('[data-rename]');
    if (rename) {
      const picked = rename.parentElement.querySelector('[data-playlist]');
      return askName(picked, picked.dataset.name, name => edit({ action: 'rename', id: Number(rename.dataset.rename), name }));
    }
    const remove = e.target.closest('[data-delete]');
    const name = remove?.parentElement.querySelector('[data-playlist]').dataset.name;
    if (remove && confirm(`Xoá playlist "${name}"?`)) edit({ action: 'delete', id: Number(remove.dataset.delete) }, () => on.pick(null));
  });

  rows.addEventListener('dragstart', e => {
    const row = e.target.closest?.('tr[draggable="true"]');
    if (!row) return;
    const star = row.querySelector('[data-favorite]');
    e.dataTransfer.setData(DRAG_TYPE, star.dataset.favoriteAll ?? star.dataset.favorite);
    e.dataTransfer.effectAllowed = 'move';
    // Only the game's icon goes with the pointer, whichever part of the row was grabbed (the studio's choice: the whole
    // row was too much), at the size the row shows it: an <img> alone would be drawn at its own size, 300px from the
    // stores. So a copy goes in a box off screen, removed once the browser has drawn it. A row whose icon did not load
    // is dragged as the browser draws it.
    const logo = row.querySelector('.game-icon');
    if (!logo?.naturalWidth) return;
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.append(Object.assign(logo.cloneNode(), { loading: 'eager' }));
    document.body.append(ghost);
    e.dataTransfer.setDragImage(ghost, 18, 18);
    setTimeout(() => ghost.remove());
  });
  // Any playlist but the one shown takes the row.
  const dropOn = e => {
    const chip = e.target.closest?.('[data-playlist]');
    return chip && chip.getAttribute('aria-pressed') !== 'true' && e.dataTransfer.types.includes(DRAG_TYPE) ? chip : null;
  };
  bar.addEventListener('dragover', e => {
    const chip = dropOn(e);
    if (!chip) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    chip.classList.add('is-drop');
  });
  bar.addEventListener('dragleave', e => {
    const chip = e.target.closest?.('[data-playlist]');
    if (chip && !chip.contains(e.relatedTarget)) chip.classList.remove('is-drop');
  });
  bar.addEventListener('drop', e => {
    const chip = dropOn(e);
    if (!chip) return;
    e.preventDefault();
    chip.classList.remove('is-drop');
    edit({ action: 'move', keys: e.dataTransfer.getData(DRAG_TYPE).split(' '), playlist: Number(chip.dataset.playlist) || null });
  });

  // A playlist of their own dragged along the row lands before or after the one under the pointer, by which half of it
  // the pointer is over. The dragged one is kept here: a drag's data cannot be read until the drop.
  let moving = null;
  const slot = e => {
    const target = moving && e.target.closest?.('[data-order]');
    if (!target || target === moving) return null;
    const box = target.getBoundingClientRect();
    return { target, after: e.clientX > box.left + box.width / 2 };
  };
  const clearSlot = () => bar.querySelectorAll('.is-drop-before, .is-drop-after').forEach(el => el.classList.remove('is-drop-before', 'is-drop-after'));
  bar.addEventListener('dragstart', e => {
    moving = e.target.closest?.('[data-order]');
    if (!moving) return;
    e.dataTransfer.setData(PLAYLIST_TYPE, moving.dataset.order);
    e.dataTransfer.effectAllowed = 'move';
    moving.classList.add('is-dragging');
  });
  bar.addEventListener('dragend', () => {
    moving?.classList.remove('is-dragging');
    moving = null;
    clearSlot();
  });
  bar.addEventListener('dragover', e => {
    const at = slot(e);
    clearSlot();
    if (!at) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    at.target.classList.add(at.after ? 'is-drop-after' : 'is-drop-before');
  });
  bar.addEventListener('drop', e => {
    const at = slot(e);
    if (!at) return;
    e.preventDefault();
    const ids = [...bar.querySelectorAll('[data-order]')].map(el => el.dataset.order);
    const before = ids.join();
    ids.splice(ids.indexOf(moving.dataset.order), 1);
    ids.splice(ids.indexOf(at.target.dataset.order) + (at.after ? 1 : 0), 0, moving.dataset.order);
    if (ids.join() !== before) edit({ action: 'order', ids: ids.map(Number) });
  });
}
