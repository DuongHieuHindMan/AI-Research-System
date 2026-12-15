// Admin Tools: the home machine's tools in one dialog opened from a button at the foot of the sidebar (22/09/2026), so
// no tool needs a button of its own. Each tool keeps its own handler; picking one closes this dialog.
import { $, isOwner } from './ui.js';

const dialog = $('#adminDialog');

export function initAdminTools() {
  if (!isOwner) return;
  $('#adminBox').hidden = false;
  $('#adminToolsOpen').addEventListener('click', () => dialog.showModal());
  $('#adminClose').addEventListener('click', () => dialog.close());
  // The tool's own listener runs first, on the button; this one, on the way up, closes the list behind it.
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.closest('[data-tool]')) dialog.close();
  });
}
