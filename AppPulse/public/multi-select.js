// A filter picked from a popover of checkboxes, used for the countries and the categories.

import { $, esc, positionMenu } from './ui.js';

// Checkboxes cannot live in FormData here (they would need a name, and filterParams keeps one value per key), so the
// popover drives a hidden input holding "all" or a comma separated list. Clearing it needs reset(): form.reset()
// skips hidden inputs.
// itemHtml(key) renders one option next to its checkbox; buttonHtml(keys) renders the button for what is applied.
export function initMultiSelect({ input, button, menu, itemHtml, buttonHtml }) {
  const items = $('.menu-items', menu);
  const count = $('.menu-head .menu-title', menu);
  const boxes = () => [...items.querySelectorAll('input[data-key]')];
  // Every option, in menu order.
  let keys = [];

  // What is ticked. An empty value means nothing is ticked, which the boxes have to show honestly,
  // otherwise "Bỏ chọn tất cả" looks like it did nothing.
  const checked = () => (input.value === 'all' ? [...keys] : input.value.split(',').filter(k => keys.includes(k)));

  // What the table ends up filtering on: with nothing ticked the query falls back to every option.
  const effective = () => {
    const ticked = checked();
    return ticked.length ? ticked : [...keys];
  };

  const renderCount = n => {
    count.textContent = `Đã chọn ${n} / ${keys.length}`;
  };

  function render() {
    const ticked = checked();
    $('.select-btn-text', button).innerHTML = buttonHtml(effective());
    renderCount(ticked.length);
    const set = new Set(ticked);
    for (const box of boxes()) box.checked = set.has(box.dataset.key);
  }

  function setOptions(list) {
    keys = list;
    items.innerHTML = keys.map(k => `<label class="check menu-check">
      <input type="checkbox" data-key="${esc(k)}">${itemHtml(k)}</label>`).join('');
    render();
  }

  // Nothing ticked, the default state: the query then falls back to every option, and a URL without this filter
  // means the same thing.
  function reset() {
    input.value = '';
    render();
  }

  // Ticks are staged inside the menu and only take effect on "Áp dụng", so picking several options costs
  // one reload instead of one per click.
  const staged = () => boxes().filter(b => b.checked).map(b => b.dataset.key);

  menu.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    positionMenu(menu, button);
    // Reopening after closing without applying starts again from what the table is actually showing.
    render();
  });
  // These boxes live inside the filter form, and the form reloads the table on both input and change. Ticking an
  // option must do neither until "Áp dụng", so both events are stopped here before they reach the form.
  for (const type of ['input', 'change']) {
    menu.addEventListener(type, e => {
      if (!e.target.matches('input[data-key]')) return;
      e.stopPropagation();
      if (type === 'change') renderCount(staged().length);
    });
  }
  menu.addEventListener('click', e => {
    const btn = e.target.closest('[data-select-all]');
    if (btn) {
      for (const box of boxes()) box.checked = btn.dataset.selectAll === '1';
      renderCount(staged().length);
      return;
    }
    if (e.target.closest('[data-apply]')) {
      const picked = staged();
      // "all" keeps the URL short and lets the query skip the filter entirely.
      input.value = picked.length === keys.length ? 'all' : picked.join(',');
      render();
      input.form.dispatchEvent(new Event('change'));
      menu.hidePopover();
    }
  });

  return { effective, render, reset, setOptions };
}
