// App-level sync orchestration. It names no platform: every step comes from the registry (src/core/registry.js).
import { loadEnv } from './auth.js';
import { db, getSetting } from './db.js';
import { loadPlatforms, platforms } from './core/registry.js';
import { runPlatformSync } from './core/sync-runner.js';

loadEnv(); // API keys in .env reach the CLI runs below too, not only the server

export const syncState = {
  running: false,
  step: 0,
  steps: 0,
  phase: '',
  done: 0,
  total: 0,
  errors: 0,
  log: [],
  error: null,
};

const logStep = (phase, done, total, errors, t0) => syncState.log.push({ phase, done, total, errors, ms: Date.now() - t0 });

// Platform modules that sync from free public sources through the source runner.
const freePlatforms = () => platforms().filter(p => p.free !== false && p.sources.length);
// Platform modules that bring their own sync (sync.run) instead; they only run in the full sync.
const customPlatforms = () => platforms().filter(p => p.sync?.run);

/** Runs each wanted platform module in turn, one sync step per platform; fills result[<platform id>]. */
async function syncModulePlatforms(wanted, result) {
  for (const p of freePlatforms().filter(p => wanted.has(p.id))) {
    const t0 = Date.now();
    syncState.step++;
    syncState.phase = p.sync?.label ?? `Đồng bộ ${p.label}`;
    syncState.total = p.sources.length;
    syncState.done = 0;
    try {
      const out = await runPlatformSync(p, { onSourceDone: () => { syncState.done++; } });
      result[p.id] = out.result;
      syncState.errors += out.errors;
      logStep(syncState.phase, out.count, out.count, out.errors, t0);
    } catch {
      syncState.errors++;
      logStep(syncState.phase, 0, syncState.total, 1, t0);
    }
  }
}

/** Once every platform has synced: modules rebuild what they derive from the fresh data (afterSync hook). */
async function runAfterSync() {
  for (const p of platforms()) await p.afterSync?.({ platform: p, state: syncState });
}

// sync_runs.result_json always carries these three lists: public/sync-ui.js renders the history from them.
const emptyResult = () => ({ charts: [], details: [], spy: [] });

const insertRun = (startedAt, options, result, errors, error) => db.prepare(`
  INSERT INTO sync_runs (started_at, finished_at, options_json, result_json, errors, error)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(startedAt, new Date().toISOString(), JSON.stringify(options), JSON.stringify(result), errors, error);

/** Fast sync of every free platform module (those the source runner handles). */
export async function runFreeSourcesSync({ sources = freePlatforms().map(p => p.id) } = {}) {
  if (syncState.running) return syncState;
  const startedAt = new Date().toISOString();
  const wanted = new Set(sources);
  const steps = freePlatforms().filter(p => wanted.has(p.id)).length + 1;
  Object.assign(syncState, { running: true, step: 0, steps, phase: 'Khởi tạo nguồn miễn phí', done: 0, total: 0, errors: 0, log: [], error: null });
  const result = emptyResult();

  try {
    await syncModulePlatforms(wanted, result);
    const t0 = Date.now();
    syncState.step++;
    syncState.phase = 'Cập nhật liên kết đa nền tảng';
    await runAfterSync();
    logStep(syncState.phase, 1, 1, 0, t0);

    insertRun(startedAt, { source: 'public', kinds: [], ...Object.fromEntries(freePlatforms().map(p => [p.id, wanted.has(p.id)])) }, result, syncState.errors, null);
  } catch (err) {
    syncState.error = err.message;
  } finally {
    syncState.running = false;
  }
  return syncState;
}

/**
 * Full sync: every platform with its own sync.run, then every free platform through the source runner,
 * then the afterSync hooks, then the sync.finish hooks. `options` (countries, stores, limitPerChart, clearMock,
 * source…) reach sync.run and sync.finish untouched.
 */
export async function runRealSync(options = {}) {
  if (syncState.running) return syncState;

  // A platform module syncs unless the sync settings turn its id off.
  const settings = getSetting('sync', {});
  const on = p => settings[p.id] !== false;
  const custom = customPlatforms().filter(on);
  const wantedPlatforms = new Set(freePlatforms().filter(on).map(p => p.id));

  const startedAt = new Date().toISOString();
  // sync.steps: a number, or a function of the options when the count depends on them
  const stepsOf = p => (typeof p.sync.steps === 'function' ? p.sync.steps(options) : p.sync.steps ?? 1);
  const totalSteps = custom.reduce((n, p) => n + stepsOf(p), 0) + wantedPlatforms.size + 1;
  Object.assign(syncState, { running: true, step: 0, steps: totalSteps, phase: 'Khởi tạo', done: 0, total: 0, errors: 0, log: [], error: null });

  const result = emptyResult();
  const record = {}; // what each sync.run reports for options_json: kinds, stores, countries, depth
  const ctx = p => ({ platform: p, options, settings, state: syncState, result, record, logStep });

  try {
    if (options.clearMock) for (const p of platforms()) p.clearMock?.();

    for (const p of custom) await p.sync.run(ctx(p));

    // every free platform module, one step each
    await syncModulePlatforms(wantedPlatforms, result);

    // LAST STEP: every module rebuilds its derived data and cross-platform matches
    const t0 = Date.now();
    syncState.step++;
    syncState.phase = 'Ghép cặp Store, tính Game nổi bật & liên kết đa nền tảng';
    syncState.total = 4;
    syncState.done = 1;
    await runAfterSync();
    syncState.done = 4;
    logStep(syncState.phase, 4, 4, 0, t0);

    // what a custom sync can only do once the derived data exists
    for (const p of custom) await p.sync.finish?.(ctx(p));

    insertRun(startedAt, { source: 'public', kinds: [], ...Object.fromEntries(freePlatforms().map(p => [p.id, wantedPlatforms.has(p.id)])), ...record }, result, syncState.errors, null);
  } catch (err) {
    syncState.error = err.message;
    insertRun(startedAt, { countries: record.countries, stores: record.stores }, result, syncState.errors + 1, err.message);
  } finally {
    syncState.running = false;
  }
  return syncState;
}

// CLI entry: platform modules must be loaded before any sync touches their tables.
// A module adds its own flag with `cli: { '--flag': run }`.
const flags = process.argv.slice(2).filter(a => a.startsWith('--'));
if (flags.length) await loadPlatforms();
const moduleCli = flags.length ? platforms().flatMap(p => Object.entries(p.cli ?? {})).find(([flag]) => flags.includes(flag)) : null;
if (moduleCli) {
  await moduleCli[1]();
} else if (process.argv.includes('--free-only')) {
  // --sources=web,steam limits the run to those platform ids; an unknown id stops it instead of silently syncing nothing.
  const asked = process.argv.find(a => a.startsWith('--sources='))?.split('=')[1].split(',').filter(Boolean);
  const unknown = (asked ?? []).filter(id => !freePlatforms().some(p => p.id === id));
  if (unknown.length) {
    console.error(`--sources: unknown platform ${unknown.join(', ')} (have ${freePlatforms().map(p => p.id).join(', ')})`);
    process.exit(2);
  }
  console.log(`Starting free sources sync (${freePlatforms().filter(p => !asked || asked.includes(p.id)).map(p => p.label).join(', ')})...`);
  const st = await runFreeSourcesSync(asked ? { sources: asked } : {});
  console.log('Free sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
} else if (process.argv.includes('--run')) {
  const clearMock = process.argv.includes('--clear-mock');
  const countries = (process.argv.find(a => a.startsWith('--countries='))?.split('=')[1] || 'us').split(',');
  console.log(`Starting real sync (countries=${countries.join(',')}, clearMock=${clearMock})...`);
  const st = await runRealSync({ countries, limitPerChart: 35, clearMock });
  console.log('Sync finished:', JSON.stringify({ error: st.error, errors: st.errors, log: st.log }, null, 2));
}
