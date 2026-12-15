// Estimate providers: one file per provider in ./estimates/, found by scanning the folder (no list to edit).
// Contract: docs/PLAN-platform-modules.md, "Hợp đồng nguồn ước lượng".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { db } from '../../db.js';
import { appKey, today } from './util.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'estimates');
const MODES = ['batch', 'on-demand', 'both'];
const byId = new Map();

/** Registers every provider file of `dir` (default: ./estimates). A second folder adds to the first. */
export async function loadProviders(dir = DIR) {
  for (const f of fs.readdirSync(dir).filter(f => /\.m?js$/.test(f)).sort()) {
    const file = path.join(dir, f);
    const p = (await import(pathToFileURL(file).href)).default;
    // The id is also the URL action /api/apps/:store/:id/<id>, hence letters and dashes only.
    const ok = p && /^[a-z][a-z-]*$/.test(p.id ?? '') && MODES.includes(p.mode) && typeof p.fetch === 'function';
    if (!ok) throw new Error(`[mobile/estimates] ${f}: default export needs id (a-z and -), mode (${MODES.join(' | ')}) and fetch()`);
    if (byId.has(p.id) && byId.get(p.id).file !== file) throw new Error(`[mobile/estimates] ${f}: duplicate provider id "${p.id}"`);
    byId.set(p.id, { label: p.id, ...p, file });
  }
  return providers();
}

/** Providers in run order; pass modes to filter, e.g. providers('batch', 'both') = those that run during sync. */
export const providers = (...modes) => [...byId.values()]
  .filter(p => !modes.length || modes.includes(p.mode))
  .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

export const provider = id => byId.get(id);

let appColumns;

/** One provider answer for one tracked app: legacy columns the UI reads (unless `columns: false`) + numbers into game_metrics. */
export function saveEstimate(prov, app, data, { columns = true } = {}) {
  if (columns) {
    const cols = prov.columns ? prov.columns(data, app) : (prov.column ? { [prov.column]: JSON.stringify(data) } : {});
    const names = Object.keys(cols);
    // Column names end up in the SQL text, so only real columns of apps pass.
    appColumns ??= new Set(db.prepare('PRAGMA table_info(apps)').all().map(c => c.name));
    for (const c of names) if (!appColumns.has(c)) throw new Error(`[mobile/estimates] ${prov.id}: apps has no column "${c}"`);
    if (names.length) {
      db.prepare(`UPDATE apps SET ${names.map(c => `${c} = ?`).join(', ')} WHERE store = ? AND id = ?`).run(...names.map(c => cols[c]), app.store, app.id);
    }
  }
  const ins = db.prepare('INSERT OR REPLACE INTO game_metrics (platform, game_id, source, metric, value, kind, day) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [metric, value] of Object.entries(prov.metrics?.(data, app) ?? {})) {
    if (value == null || !Number.isFinite(Number(value))) continue;
    ins.run('mobile', appKey(app), prov.id, metric, Number(value), prov.kind ?? 'estimate', today());
  }
}

/**
 * Runs every sync-time provider over `apps`, one after the other; apply() folds each answer into its app object.
 * A provider that throws is skipped (hooks.after gets the error) so one dead provider never stops a sync.
 * hooks: { progress, ctx, before(prov), after(prov, found, error) }; `ctx` is handed to enabled() and fetch().
 * Returns [{ prov, found }] for saveEstimates().
 */
export async function fetchEstimates(apps, hooks = {}) {
  const answers = [];
  for (const prov of providers('batch', 'both')) {
    if (prov.enabled?.(hooks.ctx) === false) continue; // off for this run: no step, no request
    hooks.before?.(prov);
    let found = new Map();
    let error = null;
    try { found = (await prov.fetch(apps, hooks.progress, hooks.ctx)) ?? found; } catch (err) { error = err; }
    for (const a of apps) {
      const data = found.get(appKey(a));
      if (data != null) prov.apply?.(a, data);
    }
    answers.push({ prov, found });
    await hooks.after?.(prov, found, error);
  }
  return answers;
}

/** Call once the app rows exist. A provider with apply() already had its column written by the row writer. */
export function saveEstimates(answers, apps) {
  for (const { prov, found } of answers) {
    for (const a of apps) {
      const data = found.get(appKey(a));
      if (data != null) saveEstimate(prov, a, data, { columns: !prov.apply });
    }
  }
}

await loadProviders();
