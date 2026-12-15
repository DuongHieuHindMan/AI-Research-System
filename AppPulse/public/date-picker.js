// Calendar for a date box, in place of the browser's own picker, whose month arrows point up and down and whose look
// cannot be styled. The box still takes typing; the calendar only writes a YYYY-MM-DD value into it.
// The box is a text box, not type="date", which shows the date in the computer's locale (mm/dd/yyyy) whatever the
// page asks: it reads YYYY-MM-DD like the Ngày phát hành column (the user asked, 05/10/2026).
import { icon } from './ui.js';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const pad = n => String(n).padStart(2, '0');
const iso = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * The box's day as YYYY-MM-DD, written back into it; '' when empty, null when it is not a real day. Typing may use
 * slashes or dots and leave out the leading zeros (2026/7/4).
 */
export function readDay(input) {
  const text = input.value.trim();
  if (!text) return '';
  const m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const date = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!date || date.getMonth() !== Number(m[2]) - 1) return null;
  return (input.value = iso(date));
}

const cell = (attr, value, text, { picked = false, current = false, outside = false } = {}) => {
  const cls = ['calendar-cell', outside && 'is-outside', current && 'is-today'].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" ${attr}="${value}" aria-pressed="${picked}">${text}</button>`;
};

/** @param {HTMLInputElement} input  a date box; a calendar button is put inside its right end */
export function initDatePicker(input) {
  Object.assign(input, { type: 'text', placeholder: 'YYYY-MM-DD', inputMode: 'numeric', maxLength: 10, autocomplete: 'off' });
  input.addEventListener('change', () => readDay(input));
  const wrap = document.createElement('div');
  wrap.className = 'date-input';
  input.replaceWith(wrap);
  // The popover sits inside the wrap, so inside the dialog, which leaves everything outside it inert.
  wrap.innerHTML = `<button type="button" class="icon-btn date-pick" aria-label="Mở lịch">${icon('calendar')}</button>
    <div class="calendar" popover>
      <div class="calendar-head">
        <button type="button" class="icon-btn" data-step="-1" aria-label="Trước">${icon('left')}</button>
        <button type="button" class="calendar-title"></button>
        <button type="button" class="icon-btn" data-step="1" aria-label="Sau">${icon('right')}</button>
      </div>
      <div class="calendar-grid"></div>
    </div>`;
  wrap.prepend(input);
  const button = wrap.querySelector('.date-pick');
  const pop = wrap.querySelector('.calendar');
  const title = pop.querySelector('.calendar-title');
  const grid = pop.querySelector('.calendar-grid');
  button.popoverTargetElement = pop;

  // The month on show, as its first day, and the view: 'day', or 'month' and 'year' to reach an old date quickly.
  // The title climbs day -> month -> year; picking a year goes back down to its months, a month to its days.
  let month;
  let view;
  // How many months the arrows move in each view.
  const STEP = { day: 1, month: 12, year: 144 };

  function render() {
    const y = month.getFullYear();
    const [pickedY, pickedM] = input.value.split('-').map(Number);
    const now = new Date();
    grid.classList.toggle('is-wide', view !== 'day');
    title.disabled = view === 'year';
    if (view === 'year') {
      const start = y - (y % 12);
      title.textContent = `${start} – ${start + 11}`;
      grid.innerHTML = Array.from({ length: 12 }, (_, i) => cell('data-year', start + i, start + i,
        { picked: start + i === pickedY, current: start + i === now.getFullYear() })).join('');
    } else if (view === 'month') {
      title.innerHTML = `${y}${icon('down')}`;
      grid.innerHTML = Array.from({ length: 12 }, (_, i) => cell('data-month', i, `Tháng ${i + 1}`,
        { picked: y === pickedY && i + 1 === pickedM, current: y === now.getFullYear() && i === now.getMonth() })).join('');
    } else {
      // Always six weeks from Monday, so the popup keeps one height; days of the months either side are dimmed.
      title.innerHTML = `Tháng ${month.getMonth() + 1}, ${y}${icon('down')}`;
      const today = iso(now);
      const lead = (month.getDay() + 6) % 7;
      let html = WEEKDAYS.map(w => `<span class="calendar-weekday">${w}</span>`).join('');
      for (let i = 0; i < 42; i++) {
        const date = new Date(y, month.getMonth(), i - lead + 1);
        const value = iso(date);
        html += cell('data-date', value, date.getDate(),
          { picked: value === input.value, current: value === today, outside: date.getMonth() !== month.getMonth() });
      }
      grid.innerHTML = html;
    }
  }

  pop.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    // Opens on the month of the date in the box, or on this month when it is empty.
    const [y, m] = input.value.split('-').map(Number);
    const shown = y && m ? new Date(y, m - 1, 1) : new Date();
    month = new Date(shown.getFullYear(), shown.getMonth(), 1);
    view = 'day';
    render();
  });
  pop.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    const box = wrap.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.min(box.bottom + 4, Math.max(8, window.innerHeight - pop.offsetHeight - 8))}px`;
  });
  // Esc closes only the calendar; left to the browser, it would close the dialog under it too.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !pop.matches(':popover-open')) return;
    e.preventDefault();
    pop.hidePopover();
  });
  pop.addEventListener('click', e => {
    const target = e.target.closest('button');
    if (!target) return;
    const d = target.dataset;
    if (target === title) view = view === 'day' ? 'month' : 'year';
    else if (d.step) month = new Date(month.getFullYear(), month.getMonth() + Number(d.step) * STEP[view], 1);
    else if (d.year) [month, view] = [new Date(Number(d.year), month.getMonth(), 1), 'month'];
    else if (d.month) [month, view] = [new Date(month.getFullYear(), Number(d.month), 1), 'day'];
    else if (d.date) {
      input.value = d.date;
      pop.hidePopover();
      input.focus();
      return;
    }
    render();
  });
}
