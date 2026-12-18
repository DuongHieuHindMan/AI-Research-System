// Browsers that reach the site through the domain, and the accounts that signed in, for this machine only (the
// server hides both from the domain). One dialog, one tab each.
import { $, api, esc, icon, isOwner, NIL, toast } from './ui.js';

const dialog = $('#visitorsDialog');
const BUTTON_MS = 30_000;
const DIALOG_MS = 10_000;

const clock = ms => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const day = ms => new Date(ms).toLocaleDateString('en-CA');
const stamp = ms => (day(ms) === day(Date.now()) ? clock(ms) : `${day(ms)} ${clock(ms)}`);

const HOME_NOTE = 'Trùng IP public của máy này: chính PC này, hoặc thiết bị khác dùng chung mạng nhà (điện thoại bắt wifi…)';

function render({ activeMinutes, active, home, visitors }) {
  $('#visitorsActive').textContent = active.toLocaleString('vi-VN');
  if (!dialog.open) return;
  $('#visitorsSummary').textContent =
    `${active} thiết bị đang truy cập (có request trong ${activeMinutes} phút gần nhất) · ${visitors.length} thiết bị trong 24 giờ qua. ` +
    'Chỉ tính truy cập qua domain; server khởi động lại thì danh sách bắt đầu lại từ đầu.' +
    (home ? ` IP public của máy này: ${home}.` : '');
  $('#visitorsList').innerHTML = visitors.length
    ? `<table class="mini-table"><thead><tr>
        <th>HWID</th><th>IP</th><th>Quốc gia</th><th>Tài khoản</th><th>Lần cuối</th><th>Lần đầu</th><th class="num">Request</th><th>Trang cuối</th><th>Trình duyệt</th>
      </tr></thead><tbody>${visitors.map(v => `<tr>
        <td>${v.device ? `<span title="${esc(v.device)}">${esc(v.device.slice(0, 8))}</span>` : '—'}${v.firstTime ? ' <span class="badge badge-new">Lần đầu</span>' : ''}</td>
        <td>${esc(v.ip)}${v.home ? ` <span class="badge badge-warn" title="${esc(HOME_NOTE)}">Mạng nhà</span>` : ''}</td>
        <td>${esc(v.country ?? '')}</td>
        <td>${v.accounts.map(esc).join('<br>')}</td>
        <td>${v.active ? '<span class="badge badge-ok">Online</span>' : esc(stamp(v.lastSeen))}</td>
        <td>${esc(stamp(v.firstVisit))}</td>
        <td class="num">${esc(v.hits.toLocaleString('vi-VN'))}</td>
        <td>${esc(v.lastPage ?? '')}</td>
        <td class="ua" title="${esc(v.userAgent)}">${esc(v.userAgent)}</td>
      </tr>`).join('')}</tbody></table>`
    : '<p class="hint">Chưa có ai truy cập qua domain.</p>';
}

// An OWNER_EMAIL owner is fixed (changed in .env only), and nobody unticks their own Owner; the server refuses both too.
const ownerLock = u => (u.envOwner ? ' disabled title="Owner trong file .env"'
  : u.self && u.owner ? ' disabled title="Không thể tự bỏ quyền Owner của chính mình"' : '');

function renderUsers({ users }) {
  $('#usersCount').textContent = `(${users.length.toLocaleString('vi-VN')})`;
  $('#usersList').innerHTML = users.length
    ? `<table class="mini-table"><thead><tr>
        <th>Gmail</th><th>Được xem</th><th>Admin</th><th>Owner</th><th>Tên</th><th>Lần đầu</th><th>Lần cuối</th><th class="num">Đã lưu</th><th class="num">Thiết bị</th>
      </tr></thead><tbody>${users.map(u => `<tr>
        <td>${esc(u.email)}${u.invited ? ` <button type="button" class="icon-btn user-remove" data-user-remove data-email="${esc(u.email)}" aria-label="Xoá" title="Xoá">${icon('x')}</button>` : ''}</td>
        <td><input type="checkbox" data-user-tick="allowed" data-email="${esc(u.email)}"${u.allowed || u.owner ? ' checked' : ''}${u.owner ? ' disabled title="Owner"' : ''} aria-label="Được xem"></td>
        <td><input type="checkbox" data-user-tick="admin" data-email="${esc(u.email)}"${u.admin || u.owner ? ' checked' : ''}${u.owner ? ' disabled title="Owner"' : ''} aria-label="Admin"></td>
        <td><input type="checkbox" data-user-tick="owner" data-email="${esc(u.email)}"${u.owner ? ' checked' : ''}${ownerLock(u)} aria-label="Owner"></td>
        <td>${u.invited ? NIL : esc(u.name ?? '')}</td>
        <td>${u.invited ? NIL : esc(stamp(Date.parse(u.firstLogin)))}</td>
        <td>${u.invited ? NIL : esc(stamp(Date.parse(u.lastLogin)))}</td>
        <td class="num">${esc(u.saved.toLocaleString('vi-VN'))}</td>
        <td class="num">${esc(u.devices.toLocaleString('vi-VN'))}</td>
      </tr>`).join('')}</tbody></table>`
    : '<p class="hint">Chưa có ai đăng nhập.</p>';
}

// The owner's ticks: only an allowed account sees the site through the domain (02/12/2026); an admin may also search
// for games, add them and buy a game's chart (05/10/2026). Ticking Admin lets the person in, unticking Được xem takes
// Admin away, so the list is drawn again from the server's answer. An email can be added before its first sign-in
// (06/12/2026). @returns {Promise<boolean>} saved
async function changeUsers(change, body) {
  try {
    renderUsers(await api(`/api/users/${change}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return true;
  } catch (err) {
    toast(`Không lưu được: ${err.message}`);
    return false;
  }
}

async function setUserTick(box) {
  const tick = box.dataset.userTick;
  // Owner is everything (settings, credits, deleting games, granting Owner), so it is asked once more.
  if (tick === 'owner' && box.checked && !confirm(`Cấp quyền Owner cho ${box.dataset.email}? Owner có toàn quyền: cài đặt, credit, xoá game, cấp quyền cho người khác.`)) {
    box.checked = false;
    return;
  }
  if (!(await changeUsers(tick, { email: box.dataset.email, [tick]: box.checked }))) box.checked = !box.checked;
}

async function refreshUsers() {
  try {
    renderUsers(await api('/api/users'));
  } catch (err) {
    $('#usersList').innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
  }
}

function renderVisits({ days, visits }) {
  $('#visitsSummary').textContent = `${visits.length.toLocaleString('vi-VN')} lượt ghé theo ngày trong ${days} ngày qua, ghi vào database nên khởi động lại vẫn còn.`;
  $('#visitsList').innerHTML = visits.length
    ? `<table class="mini-table"><thead><tr>
        <th>Ngày</th><th>HWID</th><th>IP</th><th>Quốc gia</th><th>Tài khoản</th><th>Lần cuối</th><th class="num">Request</th><th>Trang cuối</th>
      </tr></thead><tbody>${visits.map(v => `<tr>
        <td>${esc(v.day)}</td>
        <td><span title="${esc(v.device)}">${esc(v.device.slice(0, 8))}</span>${v.firstVisit && day(Date.parse(v.firstVisit)) === v.day ? ' <span class="badge badge-new">Lần đầu</span>' : ''}</td>
        <td>${esc(v.ip ?? '')}</td>
        <td>${esc(v.country ?? '')}</td>
        <td>${v.accounts.map(esc).join('<br>')}</td>
        <td>${esc(clock(Date.parse(v.lastSeen)))}</td>
        <td class="num">${esc(v.hits.toLocaleString('vi-VN'))}</td>
        <td>${esc(v.lastPage ?? '')}</td>
      </tr>`).join('')}</tbody></table>`
    : '<p class="hint">Chưa có ngày nào được ghi.</p>';
}

async function refreshVisits() {
  try {
    renderVisits(await api('/api/visits'));
  } catch (err) {
    $('#visitsList').innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
  }
}

function showTab(name) {
  for (const tab of dialog.querySelectorAll('[data-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
  for (const panel of dialog.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
}

async function refresh() {
  if (document.hidden) return;
  try {
    render(await api('/api/visitors'));
  } catch (err) {
    if (dialog.open) $('#visitorsList').innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
  }
}

export function initVisitors() {
  if (!isOwner) return;
  $('#visitorsOpen').hidden = false;
  $('#visitorsOpen').addEventListener('click', () => {
    $('#visitorsList').innerHTML = '<p class="hint">Đang tải…</p>';
    $('#usersList').innerHTML = '<p class="hint">Đang tải…</p>';
    $('#visitsList').innerHTML = '<p class="hint">Đang tải…</p>';
    dialog.showModal();
    refresh();
    refreshUsers();
    refreshVisits();
  });
  $('#visitorsTabs').addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) showTab(tab.dataset.tab);
  });
  $('#usersList').addEventListener('change', e => {
    const box = e.target.closest('[data-user-tick]');
    if (box) setUserTick(box);
  });
  $('#usersList').addEventListener('click', e => {
    const remove = e.target.closest('[data-user-remove]');
    if (remove) changeUsers('remove', { email: remove.dataset.email });
  });
  $('#userAdd').addEventListener('submit', async e => {
    e.preventDefault();
    const input = e.target.elements.email;
    if (await changeUsers('add', { email: input.value })) input.value = '';
  });
  $('#visitorsClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
  refresh();
  // The count on the button every half minute; the open list more often.
  setInterval(refresh, BUTTON_MS);
  setInterval(() => dialog.open && refresh(), DIALOG_MS);
  document.addEventListener('visibilitychange', refresh);
}
