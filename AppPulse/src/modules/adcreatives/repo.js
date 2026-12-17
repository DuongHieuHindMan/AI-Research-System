// Ads queries: creative list with per-type / per-source counts, advertisers (game publishers) ranked, source status, one creative.
import { db, parseJson } from '../../db.js';
import { hasEnv, TYPES } from './util.js';

const ACTIVE_DAYS = 3; // a creative last shown within this many days counts as running (sources refresh daily at best)
const activeCut = () => new Date(Date.now() - ACTIVE_DAYS * 86400e3).toISOString().slice(0, 10);
const num = (v, d, min, max) => Math.min(max, Math.max(min, Number.parseInt(v ?? '', 10) || d));

const SORTS = { last_seen: 'last_seen', first_seen: 'first_seen', days: 'days_running', advertiser: 'advertiser COLLATE NOCASE', impressions: 'impressions' };

function row(r, cut) {
  return {
    id: r.id, source: r.source, type: r.type, advertiser: r.advertiser, advertiser_key: r.advertiser_key, game: r.game, text: r.text,
    thumb_url: r.thumb_url, preview_url: r.preview_url, landing_url: r.landing_url, page_url: r.page_url,
    media: parseJson(r.media_json, []), regions: parseJson(r.regions_json, []),
    first_seen: r.first_seen, last_seen: r.last_seen, days_running: r.days_running, active: r.last_seen >= cut,
    impressions: r.impressions, impressions_label: r.impressions_label, impressions_kind: r.impressions_kind, fetched_at: r.fetched_at,
  };
}

// WHERE for the shared filters; `skip` leaves one out so each chip row counts against the others.
function where(p, skip = '') {
  const w = [], a = [];
  const type = p.get('type') || '';
  if (skip !== 'type' && type && type !== 'all') { w.push('type = ?'); a.push(type); }
  if (skip !== 'source' && p.get('source')) { w.push('source = ?'); a.push(p.get('source')); }
  if (p.get('advertiser')) { w.push('advertiser_key = ?'); a.push(p.get('advertiser')); }
  if (p.get('active') === '1') { w.push('last_seen >= ?'); a.push(activeCut()); }
  const q = (p.get('q') ?? '').trim();
  if (q) { w.push("(advertiser LIKE ? ESCAPE '\\' OR game LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\')"); const l = `%${q.replace(/[\\%_]/g, '\\$&')}%`; a.push(l, l, l); }
  return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', args: a };
}

export function listAds(p, sources) {
  const page = num(p.get('page'), 1, 1, 1e6), pageSize = num(p.get('page_size'), 50, 1, 200);
  const sort = SORTS[p.get('sort')] ?? SORTS.last_seen;
  const dir = p.get('dir') === 'asc' ? 'ASC' : 'DESC';
  const f = where(p);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM ad_creatives ${f.sql}`).get(...f.args).n;
  const rows = db.prepare(`SELECT * FROM ad_creatives ${f.sql} ORDER BY ${sort} ${dir} NULLS LAST, last_seen DESC, id LIMIT ? OFFSET ?`).all(...f.args, pageSize, (page - 1) * pageSize);
  const tf = where(p, 'type');
  const typeCounts = Object.fromEntries(db.prepare(`SELECT type, COUNT(*) AS n FROM ad_creatives ${tf.sql} GROUP BY type`).all(...tf.args).map(r => [r.type, r.n]));
  const sf = where(p, 'source');
  const srcCounts = Object.fromEntries(db.prepare(`SELECT source, COUNT(*) AS n FROM ad_creatives ${sf.sql} GROUP BY source`).all(...sf.args).map(r => [r.source, r.n]));
  const cut = activeCut();
  return {
    total, page, pageSize, rows: rows.map(r => row(r, cut)),
    all: Object.values(typeCounts).reduce((s, n) => s + n, 0),
    types: TYPES.map(t => ({ ...t, count: typeCounts[t.id] ?? 0 })),
    sources: sources.map(s => ({ id: s.id, label: s.label, count: srcCounts[s.id] ?? 0, needsKey: s.needsKey ?? null, disabled: s.needsKey ? !hasEnv(...s.needsKey) : false })),
  };
}

const ADV_SORTS = { active: 'active DESC, creatives DESC', creatives: 'creatives DESC', longest: 'longest DESC', last_seen: 'last_seen DESC', name: 'name COLLATE NOCASE ASC' };

// One row per advertiser name key (the same company on several sources merges), with its game titles and per-type counts.
export function listAdvertisers(p) {
  const page = num(p.get('page'), 1, 1, 1e6), pageSize = num(p.get('page_size'), 50, 1, 200);
  const f = where(p);
  const cut = activeCut();
  const typeCols = TYPES.map(t => `SUM(type = '${t.id}') AS t_${t.id}`).join(', ');
  const base = `FROM ad_creatives ${f.sql} GROUP BY advertiser_key`;
  const total = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 ${base})`).get(...f.args).n;
  const rows = db.prepare(`SELECT advertiser_key AS key, MAX(advertiser) AS name, COUNT(*) AS creatives, SUM(last_seen >= ?) AS active, MAX(days_running) AS longest,
      MAX(last_seen) AS last_seen, MIN(first_seen) AS first_seen, GROUP_CONCAT(DISTINCT source) AS sources, GROUP_CONCAT(DISTINCT NULLIF(game, '')) AS games, ${typeCols},
      (SELECT c.id FROM ad_creatives c WHERE c.advertiser_key = ad_creatives.advertiser_key ORDER BY c.days_running DESC NULLS LAST LIMIT 1) AS longest_id
    ${base} ORDER BY ${ADV_SORTS[p.get('sort')] ?? ADV_SORTS.active}, name COLLATE NOCASE LIMIT ? OFFSET ?`).all(cut, ...f.args, pageSize, (page - 1) * pageSize);
  return {
    total, page, pageSize,
    rows: rows.map(r => ({
      key: r.key, name: r.name, creatives: r.creatives, active: r.active, longest: r.longest, longest_id: r.longest_id, first_seen: r.first_seen, last_seen: r.last_seen,
      sources: (r.sources ?? '').split(',').filter(Boolean), games: (r.games ?? '').split(',').filter(Boolean).slice(0, 5),
      types: Object.fromEntries(TYPES.map(t => [t.id, r[`t_${t.id}`] ?? 0]).filter(([, n]) => n)),
    })),
  };
}

// Per source: key status, rows by type, advertisers, last run of the sync log.
export function listSources(sources) {
  const cut = activeCut();
  const stat = db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT advertiser_key) AS adv, SUM(last_seen >= ?) AS active, MAX(fetched_at) AS fetched FROM ad_creatives WHERE source = ?');
  const types = db.prepare('SELECT type, COUNT(*) AS n FROM ad_creatives WHERE source = ? GROUP BY type');
  const run = db.prepare("SELECT started_at, ok, count, error FROM source_runs WHERE platform = 'adcreatives' AND source = ? ORDER BY id DESC LIMIT 1");
  return sources.map(s => {
    const st = stat.get(cut, s.id);
    const r = run.get(s.id);
    const disabled = s.needsKey ? !hasEnv(...s.needsKey) : false;
    return {
      id: s.id, label: s.label, needsKey: s.needsKey ?? null, disabled, note: s.note ?? '',
      creatives: st.n, advertisers: st.adv, active: st.active ?? 0, fetched_at: st.fetched,
      types: Object.fromEntries(types.all(s.id).map(t => [t.type, t.n])),
      last_run: r ? { at: r.started_at, ok: !!r.ok, count: r.count, error: r.error } : null,
    };
  });
}

export function getAd(id) {
  const r = db.prepare('SELECT * FROM ad_creatives WHERE id = ?').get(id);
  if (!r) return null;
  const cut = activeCut();
  const sib = db.prepare('SELECT COUNT(*) AS n, SUM(last_seen >= ?) AS active, GROUP_CONCAT(DISTINCT source) AS sources FROM ad_creatives WHERE advertiser_key = ?').get(cut, r.advertiser_key);
  return {
    ...row(r, cut), advertiser_id: r.advertiser_id, extra: parseJson(r.extra_json, {}),
    advertiser_totals: { creatives: sib.n, active: sib.active ?? 0, sources: (sib.sources ?? '').split(',').filter(Boolean) },
  };
}
