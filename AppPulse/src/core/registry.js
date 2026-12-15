// Discovers platform modules: src/modules/<id>/index.js and their src/modules/<id>/sources/*.js.
// Adding a folder is the whole registration; nothing here names a platform.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { db } from '../db.js';
import { migrateCore } from './schema.js';

const MODULES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules');
const ID = /^[a-z][a-z0-9-]*$/;
let loaded = null;

async function importDefault(file) {
  return (await import(pathToFileURL(file).href)).default;
}

function check(cond, msg) {
  if (!cond) throw new Error(`[registry] ${msg}`);
}

async function loadSources(dir, platformId) {
  const srcDir = path.join(dir, 'sources');
  if (!fs.existsSync(srcDir)) return [];
  const out = [];
  for (const f of fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).sort()) {
    const s = await importDefault(path.join(srcDir, f));
    check(s && ID.test(s.id ?? ''), `${platformId}/sources/${f}: default export needs an id matching ${ID}`);
    check(typeof s.fetch === 'function', `${platformId}/sources/${f}: default export needs fetch()`);
    out.push({ label: s.id, ...s });
  }
  check(new Set(out.map(s => s.id)).size === out.length, `${platformId}: duplicate source ids`);
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export async function loadPlatforms() {
  if (loaded) return loaded;
  migrateCore(db);
  const list = [];
  const dirs = fs.existsSync(MODULES_DIR) ? fs.readdirSync(MODULES_DIR).sort() : [];
  for (const name of dirs) {
    const dir = path.join(MODULES_DIR, name);
    const index = path.join(dir, 'index.js');
    if (!fs.existsSync(index)) continue;
    const p = await importDefault(index);
    check(p && p.id === name, `modules/${name}/index.js: default export id must equal folder name "${name}"`);
    check(typeof p.label === 'string', `modules/${name}: label is required`);
    p.sources = await loadSources(dir, name);
    p.api ??= name;
    p.migrate?.(db);
    list.push(p);
  }
  check(new Set(list.map(p => p.api)).size === list.length, 'two platforms share the same api prefix');
  loaded = list.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  return loaded;
}

export function platforms() {
  check(loaded, 'platforms not loaded yet: await loadPlatforms() at startup');
  return loaded;
}

export const platform = id => platforms().find(p => p.id === id);
