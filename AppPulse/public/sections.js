// Platform sections (store-switch entries and their views) built from GET /api/platforms, so a new backend module
// shows up here with no frontend edit.
//
// Convention for a section whose manifest has ui = { script, init }:
//   - `script` is a module next to this file; `init` names its export, called once with load() (redraw the section).
//   - Its other exports are found by name pattern: read<Anything>Params(params), reset<Anything>(), load<Anything>().
//     (readSteamParams / resetSteam / loadSteam, readMiniParams / resetMini / loadMinigames ...)
//   - It draws into #<id>View and #<id>Filters; the store-switch radio is #f-store-<id>. Missing ones are created here.
// A platform with ui = null uses generic-ui.js: createGenericUi(platform).start(load) gives the same three functions.
import { $, api, STORE_NAME } from './ui.js';

const sections = new Map(); // id -> { p: manifest entry, ui: Promise | null }
let reload = () => {};
let platforms = [];

export const isSection = id => sections.has(id);
export const sectionIds = () => [...sections.keys()];
// Sections whose rows are games (manifest `games`), the only ones counted in game totals.
export const gameSectionIds = () => sectionIds().filter(id => sections.get(id).p.games !== false);
export const platformList = () => platforms;
export const sectionLabel = id => sections.get(id)?.p.label ?? id;
// The logo is whatever the page's own label carries; a generated entry has none and shows its name.
export const sectionLogo = id => $(`label[for="f-store-${id}"] img`)?.getAttribute('src') ?? null;

function ensureDom({ id, label, icon }) {
  if (!$(`#f-store-${id}`)) {
    $('#storeSwitch').insertAdjacentHTML('beforeend', `<input type="radio" name="store" id="f-store-${id}" value="${id}" form="filterForm"><label for="f-store-${id}"></label>`);
    const lbl = $(`label[for="f-store-${id}"]`);
    lbl.title = label;
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = label;
      img.width = 16;
      img.height = 16;
      lbl.append(img);
    } else {
      const span = document.createElement('span');
      span.className = 'store-text';
      span.textContent = label;
      lbl.append(span);
    }
  }
  if (!$(`#${id}Filters`)) $('#filterForm').insertAdjacentHTML('afterend', `<div class="steam-filters" id="${id}Filters" hidden></div>`);
  if (!$(`#${id}View`)) $('#state').insertAdjacentHTML('beforebegin', `<div class="signals" id="${id}View" hidden></div>`);
}

/** Reads the manifest once and prepares the DOM; `load` is what a section calls to redraw itself. */
export async function initSections(load) {
  reload = load;
  try {
    platforms = await api('/api/platforms');
  } catch (err) {
    console.error('Platforms unavailable:', err.message);
    return;
  }
  for (const p of platforms) {
    if (!Object.hasOwn(STORE_NAME, p.id)) STORE_NAME[p.id] = p.label; // all-games rows carry store = platform id
    if (p.section === false) continue;
    sections.set(p.id, { p, ui: null });
    ensureDom(p);
  }
}

const pick = (m, re) => m[Object.keys(m).find(k => re.test(k))] ?? (() => {});

/** The section's UI module, loaded and initialised on first use: { read(params), reset(), load() }. */
export function sectionUi(id) {
  const s = sections.get(id);
  return (s.ui ??= (async () => {
    if (!s.p.ui) return (await import('./generic-ui.js')).createGenericUi(s.p).start(reload);
    const m = await import(s.p.ui.script);
    if (typeof m[s.p.ui.init] !== 'function') throw new Error(`${s.p.ui.script} has no export ${s.p.ui.init}`);
    m[s.p.ui.init](reload);
    return { read: pick(m, /^read\w*Params$/), reset: pick(m, /^reset/), load: pick(m, /^load/) };
  })());
}

/** Clears every started section but the one in view, once its module is there. */
export function resetSections(shown) {
  for (const [id, s] of sections) s.ui?.then(ui => { if (shown() !== id) ui.reset(); });
}
