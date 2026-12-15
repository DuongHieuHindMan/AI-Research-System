// Min/max filter for one paid figure. Hidden inputs hold the plain numbers, so they are what the form sends and
// the URL keeps. The visible boxes show them short (55K, 1.5M) and accept the same forms back, and the two-thumb
// slider moves along a 1-2-5 scale, because monthly revenue and downloads run from nothing to hundreds of millions and
// an even scale would crowd every real game into its first few pixels.
const DEFAULT_STOPS = [0, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8];
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const UNITS = { K: 1e3, M: 1e6, B: 1e9 };

/** 55000 -> "55K", 1500000 -> "1.5M". */
export const formatAmount = n => short.format(n);
const formatShort = formatAmount;

/**
 * Reads what was typed: "55000", "55K", "1.5m", "$50K", "1,000,000", or "55.000" with dots grouping thousands.
 * @returns {number|null|undefined} the amount, null for an empty box, undefined when it cannot be read
 */
function parseShort(text) {
  let t = text.trim().toUpperCase().replace(/[$\s]/g, '');
  if (!t) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '');
  // A comma before one or two digits is a decimal comma: "1,5M".
  else if (/^\d+,\d{1,2}[KMB]?$/.test(t)) t = t.replace(',', '.');
  const m = t.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)([KMB])?$/);
  return m ? Math.round(Number(m[1]) * (UNITS[m[2]] ?? 1)) : undefined;
}

/**
 * @param {HTMLFieldSetElement} box  two text inputs in .range-inputs, two hidden inputs with the names, a .range-slider
 *   with two range inputs
 * @param {{ stops?: number[], format?: (n: number) => string, parse?: (text: string) => number|null|undefined }} [scale]
 *   another scale than the monthly figures' (the Steam price, 28/09/2026), as parseAmount answers
 * @returns {() => void}  redraws the boxes and slider from the hidden values, after a reset or a cleared chip
 */
export function initRangeFilter(box, { stops: STOPS = DEFAULT_STOPS, format: formatAmount = formatShort, parse: parseAmount = parseShort } = {}) {
  const LAST = STOPS.length - 1;
  const [minText, maxText] = box.querySelectorAll('.range-inputs input');
  const [minValue, maxValue] = box.querySelectorAll('input[type="hidden"]');
  const [minThumb, maxThumb] = box.querySelectorAll('input[type="range"]');
  const slider = box.querySelector('.range-slider');
  const pairs = [[minText, minValue], [maxText, maxValue]];
  for (const thumb of [minThumb, maxThumb]) {
    thumb.min = '0';
    thumb.max = String(LAST);
    thumb.step = '1';
  }
  // The default value is what form.reset() restores: the whole scale, no limit at either end.
  minThumb.defaultValue = '0';
  maxThumb.defaultValue = String(LAST);

  const read = input => (input.value === '' ? null : Number(input.value));

  // `force` rewrites a box even while it has focus; otherwise a box being typed in is left alone.
  function redraw(force = false) {
    for (const [text, value] of pairs) {
      if (force || document.activeElement !== text) {
        text.value = value.value === '' ? '' : formatAmount(Number(value.value));
        text.removeAttribute('aria-invalid');
      }
    }
    const lo = read(minValue);
    const hi = read(maxValue);
    // A value between two stops puts the thumb on the nearest stop that still includes it.
    minThumb.value = lo == null ? 0 : Math.max(0, STOPS.findLastIndex(s => s <= lo));
    const hiIndex = hi == null ? -1 : STOPS.findIndex(s => s >= hi);
    maxThumb.value = hiIndex < 0 ? LAST : hiIndex;
    slider.style.setProperty('--lo', `${(minThumb.value / LAST) * 100}%`);
    slider.style.setProperty('--hi', `${(maxThumb.value / LAST) * 100}%`);
    // Thumbs on the same stop overlap and the later one gets the pointer; near the top the low one should, or the
    // pair could never be pulled back down.
    minThumb.classList.toggle('is-top', minThumb.value === maxThumb.value && Number(minThumb.value) > LAST / 2);
  }

  function drag(e) {
    let lo = Number(minThumb.value);
    let hi = Number(maxThumb.value);
    if (lo > hi) {
      // The thumbs cannot pass each other.
      if (e.target === minThumb) lo = hi;
      else hi = lo;
    }
    // Either end of the scale means no limit on that side.
    minValue.value = lo === 0 ? '' : STOPS[lo];
    maxValue.value = hi === LAST ? '' : STOPS[hi];
    redraw();
  }

  // Typing filters as soon as the text reads as an amount; unreadable text is flagged and leaves the filter as it was.
  function type(text, value) {
    const n = parseAmount(text.value);
    if (n === undefined) {
      text.setAttribute('aria-invalid', 'true');
      return;
    }
    text.removeAttribute('aria-invalid');
    value.value = n ?? '';
    redraw();
  }

  minThumb.addEventListener('input', drag);
  maxThumb.addEventListener('input', drag);
  for (const [text, value] of pairs) {
    text.addEventListener('input', () => type(text, value));
    // Leaving the box, or Enter, turns 55000 into 55K, and puts back the last good value over unreadable text.
    text.addEventListener('change', () => redraw(true));
    text.addEventListener('keydown', e => {
      if (e.key === 'Enter') redraw(true);
    });
  }
  redraw();
  return redraw;
}
