import { $, compact, esc, icon, positionMenu } from './ui.js';

// The stores' own genres, then AppMagic's genre branches and audience tags. Changes are staged until Apply, like the
// other sidebar pickers.
export function initGameGenrePicker({ input, button, menu, label }) {
  const items = $('.menu-items', menu);
  const search = $('input[type="search"]', menu);
  const count = $('.menu-title', menu);
  let roots = [];
  let nodes = new Map();
  let selected = new Set();
  let expanded = new Set();
  const checked = () => input.value.split(',').filter(k => nodes.has(k));
  const ancestors = node => {
    const result = [];
    for (let parent = node.parent; parent; parent = parent.parent) result.push(parent);
    return result;
  };
  const covered = node => selected.has(node.key) || ancestors(node).some(n => selected.has(n.key));
  const descendants = node => node.children.flatMap(child => [child, ...descendants(child)]);

  function renderButton() {
    const keys = checked();
    $('.select-btn-text', button).innerHTML = `${keys.length ? '' : icon('grid')}<span>${esc(keys.length ? keys.length <= 2
      ? keys.map(k => nodes.get(k).name).join(', ') : `${keys.length} thể loại` : 'Tất cả thể loại')}</span>`;
  }

  function renderItems() {
    const focusedKey = document.activeElement?.dataset.key;
    const focusedBranch = document.activeElement?.dataset.expand;
    const query = search.value.trim().toLocaleLowerCase();
    const matches = node => node.name.toLocaleLowerCase().includes(query) || node.children.some(matches);
    const row = (node, depth = 0, parentMatched = false) => {
      if (query && !parentMatched && !matches(node)) return '';
      const ownMatch = parentMatched || node.name.toLocaleLowerCase().includes(query);
      const open = query ? true : expanded.has(node.key);
      const children = node.children.length > 0;
      return `<div class="genre-node" style="--genre-depth:${depth}">
        <div class="genre-row">
          ${children ? `<button type="button" class="genre-expand" data-expand="${esc(node.key)}" aria-label="${esc(node.name)}" aria-expanded="${open}">${icon('right')}</button>` : '<span class="genre-spacer"></span>'}
          <label class="check menu-check"><input type="checkbox" data-key="${esc(node.key)}" ${covered(node) ? 'checked' : ''}><span>${esc(node.name)}</span>${node.count != null ? `<span class="genre-count">${compact(node.count)}</span>` : ''}</label>
        </div>
        ${children && open ? node.children.map(child => row(child, depth + 1, ownMatch)).join('') : ''}
      </div>`;
    };
    const groups = [
      ['Thể loại store (Google Play · App Store)', roots.filter(n => !n.key.includes(':'))],
      ['Nhóm game', roots.filter(n => n.key.startsWith('meta:'))],
      ['Đồ họa', roots.filter(n => n.key.startsWith('art:'))],
      ['Thể loại AppMagic', roots.filter(n => n.key.startsWith('am:'))],
    ];
    items.innerHTML = groups.map(([title, group]) => {
      const html = group.map(n => row(n)).join('');
      return html ? `<div class="genre-group-title">${title}</div>${html}` : '';
    }).join('') || '<div class="genre-empty">Không có thể loại phù hợp</div>';
    for (const box of items.querySelectorAll('input[data-key]')) {
      const node = nodes.get(box.dataset.key);
      box.indeterminate = !covered(node) && descendants(node).some(n => selected.has(n.key));
      if (box.dataset.key === focusedKey) box.focus();
    }
    for (const btn of items.querySelectorAll('button[data-expand]')) if (btn.dataset.expand === focusedBranch) btn.focus();
    count.textContent = `Đã chọn ${selected.size}`;
  }

  function render() {
    selected = new Set(checked());
    renderButton();
    renderItems();
  }

  // store: the stores' own genres, [{ key: 'GAME_CASUAL', name, count }], keys without a prefix.
  function setOptions({ genres = [], meta = [], art = [], store = [] }) {
    nodes = new Map();
    roots = [];
    function add(key, name, parent = null, count = null) {
      if (nodes.has(key)) return nodes.get(key);
      const node = { key, name, parent, count, children: [] };
      nodes.set(key, node);
      (parent ? parent.children : roots).push(node);
      return node;
    }
    for (const c of store) add(c.key, c.name, null, c.count);
    for (const name of meta) add(`meta:${name}`, name);
    for (const name of art) add(`art:${name}`, name);
    for (const path of genres) {
      let parent = null;
      for (const name of path) parent = add(`am:${name}`, name, parent);
    }
    const sort = list => {
      list.sort((a, b) => a.name.localeCompare(b.name));
      list.forEach(n => sort(n.children));
    };
    sort(roots);
    input.value = checked().join(',');
    render();
  }

  search.addEventListener('input', e => { e.stopPropagation(); renderItems(); });
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter') e.preventDefault();
  });
  for (const type of ['input', 'change']) menu.addEventListener(type, e => {
    e.stopPropagation();
    if (type !== 'change' || !e.target.matches('input[data-key]')) return;
    const node = nodes.get(e.target.dataset.key);
    if (e.target.checked) {
      selected.add(node.key);
      for (const child of descendants(node)) selected.delete(child.key);
    } else {
      // Split a selected ancestor into the sibling branches left selected when a child is unticked.
      for (const parent of ancestors(node).reverse()) {
        if (!selected.delete(parent.key)) continue;
        for (const child of parent.children) selected.add(child.key);
      }
      selected.delete(node.key);
      for (const child of descendants(node)) selected.delete(child.key);
    }
    renderItems();
  });
  menu.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    search.value = '';
    expanded = new Set();
    for (const key of checked()) for (const parent of ancestors(nodes.get(key))) expanded.add(parent.key);
    render();
    positionMenu(menu, button);
    const width = Math.min(520, window.innerWidth - 16);
    menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(8, Math.min(button.getBoundingClientRect().left, window.innerWidth - width - 8))}px`;
    search.focus();
  });
  menu.addEventListener('click', e => {
    const expand = e.target.closest('[data-expand]');
    if (expand) {
      const key = expand.dataset.expand;
      if (!expanded.delete(key)) expanded.add(key);
      renderItems();
    }
    if (e.target.closest('[data-select-all]')) {
      // An empty selection means all games, including those without an AppMagic classification.
      selected.clear();
      renderItems();
    }
    if (e.target.closest('[data-cancel]')) menu.hidePopover();
    if (e.target.closest('[data-apply]')) {
      input.value = [...selected].filter(key => !ancestors(nodes.get(key)).some(n => selected.has(n.key))).sort().join(',');
      render();
      input.form.dispatchEvent(new Event('change'));
      menu.hidePopover();
    }
  });
  return { setOptions, render, effective: checked, reset() { input.value = ''; render(); } };
}
