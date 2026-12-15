// The Telegram row of Admin Tools: whether the bot is set up, which lists its message after a sync names the new
// rows of, and who wrote to the bot, each made an admin or not (src/telegram.js). Saved as soon as a box changes. The
// Lịch sử tab lists who looked what up.
import { $, api, esc, isOwner, toast } from './ui.js';

const boxes = () => [...document.querySelectorAll('input[name="telegramKinds"]')];
const pad = n => String(n).padStart(2, '0');
const stamp = iso => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function render(state) {
  $('#telegramStatus').textContent = state.ready ? 'Bot đã kết nối.' : 'Chưa kết nối bot (data/telegram.txt).';
  for (const box of boxes()) box.checked = !!state.kinds[box.value];
  // The owner, `chat` in data/telegram.txt, is an admin whatever is ticked here. A username added by hand waits for
  // its first message to the bot; unticking it drops it.
  $('#telegramChats').innerHTML = state.chats.length
    ? `<table class="mini-table"><thead><tr><th>Tên</th><th>Username</th><th>Lần cuối</th><th>Admin</th></tr></thead><tbody>${state.chats.map(c => `<tr>
        <td>${esc(c.name ?? (c.pending ? '' : c.id))}</td>
        <td>${c.username ? `@${esc(c.username)}` : ''}</td>
        <td>${c.pending ? '<span class="hint">Chờ nhắn bot</span>' : esc(stamp(c.lastSeen))}</td>
        <td><input type="checkbox" ${c.pending ? `data-invite="${esc(c.username)}"` : `data-admin="${esc(c.id)}"`}${c.admin ? ' checked' : ''}${c.owner ? ' disabled title="Chủ bot"' : ''} aria-label="Admin"></td>
      </tr>`).join('')}</tbody></table>`
    : '<p class="hint">Chưa ai nhắn cho bot.</p>';
}

// Who looked what up, newest first (src/telegram.js, lookupLog); a long link is cut, its whole text on hover.
async function loadLog() {
  const list = $('#telegramLog');
  list.innerHTML = '<p class="hint">Đang tải…</p>';
  try {
    const { rows } = await api('/api/telegram/log');
    list.innerHTML = rows.length
      ? `<table class="mini-table"><thead><tr><th>Thời gian</th><th>Người dùng</th><th>Tìm</th><th>Kết quả</th></tr></thead><tbody>${rows.map(r => `<tr>
          <td>${esc(stamp(r.at))}</td>
          <td>${esc(r.username ? `@${r.username}` : r.name ?? '')}</td>
          <td class="telegram-query" title="${esc(r.query)}">${esc(r.query)}</td>
          <td>${esc(r.result ?? '')}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="hint">Chưa có lượt tìm nào.</p>';
  } catch (err) {
    list.innerHTML = `<p class="field-error">${esc(err.message)}</p>`;
  }
}

// Cài đặt or Lịch sử; the log is read again each time its tab opens.
function showTab(dialog, name) {
  for (const tab of dialog.querySelectorAll('[data-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
  for (const panel of dialog.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
  if (name === 'log') loadLog();
}

// `box` is the checkbox the change came from, put back when saving fails. @returns {Promise<boolean>} saved
async function post(body, box) {
  try {
    render(await api('/api/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return true;
  } catch (err) {
    if (box) box.checked = !box.checked;
    toast(`Không lưu được: ${err.message}`);
    return false;
  }
}

export function initTelegram() {
  if (!isOwner) return;
  const dialog = $('#telegramDialog');
  $('#telegramOpen').hidden = false;
  $('#telegramOpen').addEventListener('click', async () => {
    $('#telegramStatus').textContent = 'Đang tải…';
    showTab(dialog, 'settings');
    dialog.showModal();
    try {
      render(await api('/api/telegram'));
    } catch (err) {
      $('#telegramStatus').textContent = `Không tải được: ${err.message}`;
    }
  });
  $('#telegramClose').addEventListener('click', () => dialog.close());
  $('#telegramTabs').addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) showTab(dialog, tab.dataset.tab);
  });
  for (const box of boxes()) {
    box.addEventListener('change', () => post(Object.fromEntries(boxes().map(b => [b.value, b.checked])), box));
  }
  $('#telegramChats').addEventListener('change', e => {
    const box = e.target.closest('[data-admin], [data-invite]');
    if (!box) return;
    post(box.dataset.invite ? { uninvite: box.dataset.invite } : { admin: { id: box.dataset.admin, on: box.checked } }, box);
  });
  $('#telegramInvite').addEventListener('submit', async e => {
    e.preventDefault();
    const input = e.target.elements.who;
    if (await post({ invite: input.value })) input.value = '';
  });
}
