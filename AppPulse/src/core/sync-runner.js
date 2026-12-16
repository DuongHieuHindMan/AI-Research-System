// Runs one platform's sources: each in isolation (own timeout + error), then hands the results to the platform's save().
// A failing source never removes rows written by another source: save() only sees which sources succeeded.
import { db, getSetting } from '../db.js';
import { saveGeneric } from './generic.js';

const today = () => new Date().toLocaleDateString('en-CA');

function withTimeout(promise, ms, label) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}: quá ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

const sourceSettings = (p, s) => ({ enabled: s.enabled, ...getSetting(`source:${p.id}/${s.id}`, {}) }); // a source may ship enabled:false (e.g. robots.txt disallow)

export async function runSource(p, s) {
  const t0 = Date.now();
  try {
    const out = await withTimeout(Promise.resolve().then(() => s.fetch({ db, platform: p, settings: sourceSettings(p, s) })), s.timeoutMs ?? 120000, s.label);
    const list = Array.isArray(out) ? out : (out?.items ?? []);
    return { source: s, items: list, metrics: Array.isArray(out) ? [] : (out?.metrics ?? []), raw: out, error: null, ms: Date.now() - t0 };
  } catch (err) {
    return { source: s, items: [], metrics: [], raw: null, error: err?.message || String(err), ms: Date.now() - t0 };
  }
}

function writeMetrics(p, results) {
  const day = today();
  const ins = db.prepare(`INSERT OR REPLACE INTO game_metrics (platform, game_id, source, metric, value, kind, day) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const r of results) {
      if (r.error) continue;
      const rows = [...r.metrics, ...(p.metricsOf ? r.items.flatMap(it => p.metricsOf(it, r.source) ?? []) : [])];
      for (const m of rows) {
        if (m.value == null || !Number.isFinite(Number(m.value))) continue;
        ins.run(p.id, String(m.game_id), r.source.id, m.metric, Number(m.value), m.kind ?? 'exact', day);
        n++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return n;
}

function recordRuns(p, results, startedAt) {
  const ins = db.prepare('INSERT INTO source_runs (platform, source, started_at, ms, ok, count, error) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const r of results) ins.run(p.id, r.source.id, startedAt, r.ms, r.error ? 0 : 1, r.items.length, r.error);
}

/**
 * Returns { count, errors, report, result }: `report` is one line per source for the sync log,
 * `result` is what the platform wants stored in sync_runs.result_json (defaults to report).
 */
export async function runPlatformSync(p, { onSourceDone } = {}) {
  const startedAt = new Date().toISOString();
  const sources = p.sources.filter(s => sourceSettings(p, s).enabled !== false);
  const results = await Promise.all(sources.map(async s => {
    const r = await runSource(p, s);
    onSourceDone?.(r);
    return r;
  }));
  const saved = (await (p.sync?.save ?? saveGeneric)(results, { db, platform: p })) ?? {};
  writeMetrics(p, results);
  recordRuns(p, results, startedAt);
  const report = saved.report ?? results.map(r => ({ platform: r.source.label, count: r.items.length, error: r.error }));
  return {
    count: saved.count ?? results.reduce((s, r) => s + r.items.length, 0),
    errors: saved.errors ?? results.filter(r => r.error).length,
    report,
    result: saved.result ?? report,
  };
}
