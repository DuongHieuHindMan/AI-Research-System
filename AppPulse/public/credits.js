import { $, api, esc, isOwner } from './ui.js';

let pending = null;

/**
 * Refresh the balance without delaying the game table.
 * @param {boolean} [force]  skip the server's one-minute cache; reading the balance costs no credit either way
 */
export function refreshCredits(force = false) {
  if (!isOwner) return Promise.resolve(); // the balance box stays hidden on the public domain
  if (pending) return pending;
  pending = (async () => {
    // The balance is its own reload button, its icon turning while it loads; a click then joins the pending request.
    const box = $('#spyCredits');
    const value = $('#spyCreditsValue');
    const spinner = $('.icon', box);
    spinner.classList.add('is-spinning');
    try {
      const { remaining } = await api(force ? '/api/spy/credits?fresh=1' : '/api/spy/credits');
      const available = Number.isSafeInteger(remaining) && remaining >= 0;
      value.textContent = available ? remaining.toLocaleString('vi-VN') : '';
      box.hidden = !available;
    } catch {
      value.textContent = '';
      box.hidden = true;
    } finally {
      spinner.classList.remove('is-spinning');
      pending = null;
    }
  })();
  return pending;
}

/** Keep the balance current while the page is visible. */
export function initCredits() {
  if (!isOwner) return;
  refreshCredits();
  $('#spyCredits').addEventListener('click', () => refreshCredits(true));
  setInterval(() => {
    if (!document.hidden) refreshCredits();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCredits();
  });
}

// ---------- Lịch sử credit (Admin Tools) ----------

const SOURCES = {
  'sync:charted': 'Đồng bộ · game mới từ chart',
  'sync:catalogue': 'Đồng bộ · danh mục',
  'sync:metrics': 'Đồng bộ · số liệu',
  'sync:monthly': 'Đồng bộ · 12 tháng',
  search: 'Tìm game',
  detail: 'Panel chi tiết',
  refresh: 'Panel chi tiết · lấy lại toàn bộ',
  telegram: 'Telegram · thêm game',
  import: 'Thêm game · 12 tháng',
  publisher: 'Nhà phát hành · theo dõi',
  'sync:wechat': 'Đồng bộ · theo dõi bản iOS WeChat',
};
const KINDS = { outside: 'Tiêu ngoài app', topup: 'Nạp / đặt lại tháng', start: 'Số dư ban đầu' };
const STORES = { gp: 'Google Play', ios: 'App Store' };
// The summary adds the three sync steps up.
const GROUPS = { search: 'Tìm game', import: 'Tìm game', detail: 'Panel chi tiết', refresh: 'Panel chi tiết', telegram: 'Telegram', publisher: 'Nhà phát hành' };
const group = r => (r.kind === 'outside' ? 'Ngoài app' : r.source?.startsWith('sync:') ? 'Đồng bộ' : GROUPS[r.source] ?? 'Khác');

// Who spent: a Telegram row names its admin (rows before 01/10/2026 have none), a web row through the domain the Gmail
// of the admin or owner signed in (05/10/2026); the rest come from the home machine or from the sync.
const admin = r => (r.kind !== 'call' ? '' : r.source === 'telegram' ? r.admin ?? '—' : r.source?.startsWith('sync:') ? 'Tự động' : r.admin ?? 'Máy nhà');

const vn = n => n.toLocaleString('vi-VN');
const signed = n => (n == null ? '' : n > 0 ? `+${vn(n)}` : n < 0 ? `−${vn(-n)}` : '0');
const pad = n => String(n).padStart(2, '0');
const stamp = iso => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
};

function renderCreditLog({ rows }) {
  const now = new Date();
  const spent = new Map();
  for (const r of rows) {
    const d = new Date(r.at);
    if (r.change >= 0 || d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) continue;
    spent.set(group(r), (spent.get(group(r)) ?? 0) - r.change);
  }
  const total = [...spent.values()].reduce((a, b) => a + b, 0);
  $('#creditLogSummary').textContent = `Tháng ${now.getMonth() + 1} đã dùng ${vn(total)}` +
    (spent.size ? `: ${[...spent].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${vn(n)}`).join(' · ')}` : '');
  $('#creditLogList').innerHTML = rows.length
    ? `<table class="mini-table"><thead><tr>
        <th>Thời gian</th><th>Nguồn</th><th>Admin</th><th>Game</th><th>Store</th><th class="num">Kết quả</th><th class="num">Credit</th><th class="num">Số dư</th><th>Lỗi</th>
      </tr></thead><tbody>${rows.map(r => `<tr>
        <td>${esc(stamp(r.at))}</td>
        <td>${esc(r.kind === 'call' ? SOURCES[r.source] ?? 'Khác' : KINDS[r.kind] ?? r.kind)}</td>
        <td>${esc(admin(r))}</td>
        <td class="credit-log-text">${esc(r.subject ?? '')}</td>
        <td>${esc(STORES[r.store] ?? '')}</td>
        <td class="num">${r.rows == null ? '' : esc(vn(r.rows))}</td>
        <td class="num">${esc(signed(r.change))}</td>
        <td class="num">${r.balance == null ? '' : esc(vn(r.balance))}</td>
        <td class="credit-log-text">${r.error ? `${r.status ? `HTTP ${esc(r.status)}: ` : ''}${esc(r.error)}` : ''}</td>
      </tr>`).join('')}</tbody></table>`
    : '<p class="hint">Chưa có lần tiêu credit nào.</p>';
}

/** The Lịch sử credit row of Admin Tools and its dialog. */
export function initCreditLog() {
  if (!isOwner) return;
  const dialog = $('#creditLogDialog');
  $('#creditLogOpen').hidden = false;
  $('#creditLogOpen').addEventListener('click', async () => {
    $('#creditLogSummary').textContent = '';
    $('#creditLogList').innerHTML = '<p class="hint">Đang tải…</p>';
    dialog.showModal();
    try {
      renderCreditLog(await api('/api/spy/credits/log'));
    } catch (err) {
      $('#creditLogList').innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
    }
  });
  $('#creditLogClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
}
