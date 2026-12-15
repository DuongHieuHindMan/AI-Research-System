// The paid source's 12-month history as a trend line small enough for a table cell.
import { t } from './i18n.js';
import { esc, NIL } from './ui.js';

// The 12 full months before the month the data was bought in, so a month the source skipped shows as a gap.
export function monthAxis(fetchedAt) {
  const d = new Date(fetchedAt);
  return Array.from({ length: 12 }, (_, i) => {
    const m = new Date(d.getFullYear(), d.getMonth() - 12 + i, 1);
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  });
}

// The column header: its name over a legend of which colour is which line, since the cell has no hover to say it.
export const trendHead = () => `<span class="th-stack">${esc(t('trend'))}<span class="trend-legend">
  <span data-field="revenue">${esc(t('revenue'))}</span><span data-field="downloads">${esc(t('downloads'))}</span><span data-field="daily">${esc(t('downloadsDay'))}</span></span></span>`;

const WIDTH = 96;
const HEIGHT = 28;
const PAD = 2;

const daysIn = m => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
const DAY_MS = 86_400_000;

// Revenue, downloads and daily installs (Google Play, 14/10/2026) as lines, each on its own scale from zero, with no
// axes and no hover: the cell only says which way a game is heading, the detail panel has the numbers. As there, a
// month's figure sits mid-column, a day inside its month's column, and the daily line runs on into the months after
// the last full one. A series with nothing above zero is left out.
export function trendCell(monthly) {
  if (!monthly?.months?.length && !monthly?.daily) return NIL;
  const full = monthAxis(monthly.fetchedAt);
  const days = (monthly.daily?.ipd ?? []).map((v, i) => ({
    date: new Date(Date.parse(`${monthly.daily.start}T00:00:00Z`) + i * monthly.daily.step * DAY_MS).toISOString().slice(0, 10), v,
  }));
  const axis = [...full, ...new Set(days.map(d => d.date.slice(0, 7)).filter(m => m > full.at(-1)))];
  const byMonth = new Map(monthly.months.map(m => [m.month, m]));
  const step = (WIDTH - 2 * PAD) / axis.length;
  // Each series as [column, value] points, the column fractional for a day.
  const series = {
    daily: days.filter(d => axis.includes(d.date.slice(0, 7)))
      .map(d => [axis.indexOf(d.date.slice(0, 7)) + (Number(d.date.slice(8)) - 0.5) / daysIn(d.date.slice(0, 7)) - 0.5, d.v]),
    ...Object.fromEntries(['revenue', 'downloads'].map(field => [field, axis.map((m, i) => [i, byMonth.get(m)?.[field] ?? null])])),
  };
  const lines = Object.entries(series).map(([field, points]) => {
    const max = Math.max(0, ...points.map(p => p[1]).filter(v => v != null));
    if (!(max > 0)) return '';
    let path = '';
    points.forEach(([c, v], i) => {
      if (v == null) return;
      const start = i === 0 || points[i - 1][1] == null;
      // A point with no neighbour draws as a dot: a zero-length segment with round caps.
      path += `${start ? 'M' : 'L'}${(PAD + (c + 0.5) * step).toFixed(1)},${(HEIGHT - PAD - (HEIGHT - 2 * PAD) * (v / max)).toFixed(1)}${start && points[i + 1]?.[1] == null ? 'h0' : ''}`;
    });
    return `<path class="trend-line" data-field="${field}" d="${path}"/>`;
  }).join('');
  if (!lines) return NIL;
  return `<svg class="trend" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Xu hướng doanh thu và lượt tải 12 tháng">${lines}</svg>`;
}
