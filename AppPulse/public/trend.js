// The paid source's 12-month history as a trend line small enough for a table cell.
import { t } from './i18n.js';
import { esc, icon, isAdmin, NIL } from './ui.js';

// The 12 full months before the month the data was bought in, so a month the source skipped shows as a gap.
export function monthAxis(fetchedAt) {
  const d = new Date(fetchedAt ?? Date.now());
  return Array.from({ length: 12 }, (_, i) => {
    const m = new Date(d.getFullYear(), d.getMonth() - 12 + i, 1);
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  });
}

// The column header: its name over a legend of which colour is which line, since the cell has no hover to say it.
export const trendHead = (withBatch = false) => `<span class="th-stack"><span class="th-trend-top">${esc(t('trend'))}${withBatch && isAdmin
  ? `<button type="button" class="icon-btn trend-batch-btn" data-trend-batch title="Tải biểu đồ 12 tháng cho các game đang hiển thị" aria-label="Tải biểu đồ 12 tháng cho các game đang hiển thị">${icon('chartAdd')}</button>`
  : ''}</span><span class="trend-legend">
  <span data-field="revenue">${esc(t('revenue'))}</span><span data-field="downloads">${esc(t('downloads'))}</span><span data-field="daily">${esc(t('downloadsDay'))}</span></span></span>`;

const WIDTH = 96;
const HEIGHT = 28;
const PAD = 2;

const daysIn = m => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
const DAY_MS = 86_400_000;

function normalizeDays(daily) {
  if (Array.isArray(daily)) {
    return daily
      .filter(d => d && d.date && d.ipd != null)
      .map(d => ({ date: String(d.date).slice(0, 10), v: Number(d.ipd) }));
  }
  if (daily?.ipd?.length && daily.start) {
    const baseMs = Date.parse(`${daily.start}T00:00:00Z`);
    const step = Number(daily.step) || 1;
    return daily.ipd.map((v, i) => ({
      date: new Date(baseMs + i * step * DAY_MS).toISOString().slice(0, 10),
      v: Number(v),
    }));
  }
  return [];
}

// Revenue, downloads and daily installs (Google Play, 14/10/2026) as lines, each on its own scale from zero, with no
// axes and no hover: the cell only says which way a game is heading, the detail panel has the numbers. As there, a
// month's figure sits mid-column, a day inside its month's column, and the daily line runs on into the months after
// the last full one. A series with nothing above zero is left out.
// Charts fetched on this page (row button, batch button, detail panel), by listing: a list drawn again from data
// that predates the fetch still shows the line instead of the fetch button.
const fetchedCharts = new Map();
export function rememberChart(store, id, monthly) {
  if (store && id && monthly) fetchedCharts.set(`${store}:${id}`, monthly);
}

export function trendCell(monthly, app = null) {
  const emptyCell = () => (app && (app.store === 'gp' || app.store === 'ios') && isAdmin
    ? `<button type="button" class="icon-btn trend-fetch-btn" data-trend-fetch="${esc(app.store)}:${esc(app.id)}" title="Xem biểu đồ 12 tháng" aria-label="Xem biểu đồ 12 tháng">${icon('chartAdd')}</button>`
    : NIL);
  if (!monthly && app) monthly = fetchedCharts.get(`${app.store}:${app.id}`);
  if (!monthly) return emptyCell();
  const monthsArr = Array.isArray(monthly.months) ? monthly.months : [];
  const days = normalizeDays(monthly.daily);
  if (!monthsArr.length && !days.length) return emptyCell();
  const full = monthAxis(monthly.fetchedAt ?? Date.now());
  const axis = [...full, ...new Set(days.map(d => d.date.slice(0, 7)).filter(m => m > full.at(-1)))];
  const byMonth = new Map(monthsArr.map(m => [m.month, m]));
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
  if (!lines) return emptyCell();
  return `<svg class="trend" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Xu hướng doanh thu và lượt tải 12 tháng">${lines}</svg>`;
}
