// Every mobile endpoint (moved from server.js): JSON, status codes, messages and role checks are unchanged.
import { db, parseJson } from '../../db.js';
import { lookupAppStoreBatch, lookupAppStoreDeveloper, searchAppStore } from './lib/appstore.js';
import { fetchAndSaveSpyChart, fetchSpyCredits, fetchSpyDaily, hasSpyApiKey, searchSpyApps } from './lib/appstorespy.js';
import { fetchGooglePlayDetail, searchGooglePlay } from './lib/googleplay.js';
import { provider, saveEstimate } from './estimates.js';
import { compactMonthlyForList, getAppDetail, getDeveloper, listApps, listLinked, listSignals, listWaves, rowToApp, toFtsQuery } from './repo.js';
import { importRealApp } from './sync.js';

const NO_SPY_KEY = 'Chưa cấu hình APPSTORESPY_API_KEY trong file .env';
const SPY_CHART_ADMIN_ONLY = 'Chỉ Admin trở lên được lấy biểu đồ AppstoreSpy';
const SPY_CHART_VIEW_ADMIN_ONLY = 'Chỉ Admin trở lên được xem biểu đồ 12 tháng';

// The 12-month chart (apps.monthly_json) is the admins' alone, even one already bought (user, 18/12/2026): every answer
// a visitor gets from this module leaves out each `monthly` it holds, in a list, a game or a publisher's games.
const withoutMonthly = v => (Array.isArray(v) ? v.map(withoutMonthly)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'monthly').map(([k, x]) => [k, withoutMonthly(x)]))
    : v);
const chartsForAdminsOnly = r => ({
  ...r,
  handler: ctx => r.handler(ctx.isAdmin ? ctx : { ...ctx, json: (body, status) => ctx.json(withoutMonthly(body), status) }),
});

// apps.monthly_json as the chart endpoints answer it; the daily series is stored as a list of points or packed (start, step, ipd).
function formatMonthlyPayload(monthly) {
  if (!monthly) {
    return { available: hasSpyApiKey(), fetchedAt: null, months: null, daily: [] };
  }
  let dailyPts = [];
  if (Array.isArray(monthly.daily)) {
    dailyPts = monthly.daily;
  } else if (monthly.daily?.ipd) {
    dailyPts = monthly.daily.ipd.map((ipd, i) => ({
      date: new Date(Date.parse(`${monthly.daily.start}T00:00:00Z`) + i * monthly.daily.step * 86_400_000).toISOString().slice(0, 10),
      ipd,
    }));
  }
  return {
    available: true,
    fetchedAt: monthly.fetchedAt ?? null,
    months: Array.isArray(monthly.months) ? monthly.months : null,
    daily: dailyPts,
  };
}

// POST /api/apps/batch-monthly: the 12-month charts of up to 30 listed apps at once (the list's "load charts" button).
async function batchMonthly(ctx) {
  if (!ctx.isAdmin) return ctx.json({ error: SPY_CHART_ADMIN_ONLY }, 403);
  if (!hasSpyApiKey()) return ctx.json({ error: NO_SPY_KEY }, 400);
  const { items = [], includeDaily = true } = await ctx.readBody();
  const list = (Array.isArray(items) ? items : [])
    .filter(it => (it?.store === 'gp' || it?.store === 'ios') && it?.id)
    .slice(0, 30);
  const out = [];
  const errors = [];
  let idx = 0;
  let stopEarly = false;
  const workers = Array.from({ length: Math.min(2, list.length) }, async () => {
    while (idx < list.length && !stopEarly) {
      const it = list[idx++];
      try {
        const row = db.prepare('SELECT downloads_daily FROM apps WHERE store = ? AND id = ?').get(it.store, String(it.id));
        if (!row) continue;
        const withDaily = Boolean(includeDaily) && it.store === 'gp' && (row.downloads_daily ?? 0) > 0;
        const next = await fetchAndSaveSpyChart(it.store, String(it.id), {
          includeDaily: withDaily,
          source: 'detail',
          admin: ctx.userEmail,
        });
        out.push({ store: it.store, id: String(it.id), monthly: compactMonthlyForList(next) });
      } catch (err) {
        errors.push(`${it.store}:${it.id}: ${err.message}`);
        if (err.status === 402 || err.status === 403) stopEarly = true;
      }
    }
  });
  await Promise.all(workers);
  return ctx.json({ rows: out, errors });
}

// /api/apps/(gp|ios)/:id[/action]. Returns false when nothing here answers, so the app-level chain decides (403 or 404).
async function appRoute(ctx) {
  const { method } = ctx;
  const store = ctx.match[1];
  const id = decodeURIComponent(ctx.match[2]);
  const action = ctx.match[3] || null;

  if (!action && method === 'GET') {
    let detail = getAppDetail(store, id);
    if (!detail) return ctx.json({ error: 'Không tìm thấy game trong database' }, 404);
    // Lazy-load free store description & screenshots on first open for lightweight bulk-crawled rows
    const curD = detail.app.detail ?? {};
    if (!curD.description && !(curD.screenshots?.length)) {
      try {
        let live = null;
        if (store === 'gp') live = await fetchGooglePlayDetail(id, detail.app.country || 'us');
        else live = (await lookupAppStoreBatch([id], detail.app.country || 'us')).get(String(id)) || null;
        if (live?.detail) {
          const mergedDetail = { ...curD, ...live.detail, websiteUrl: live.website_url || curD.websiteUrl || null };
          db.prepare(`
            UPDATE apps SET
              detail_json = ?,
              icon = COALESCE(NULLIF(icon, ''), ?),
              version = COALESCE(version, ?),
              content_rating = COALESCE(content_rating, ?),
              iap_range = COALESCE(iap_range, ?)
            WHERE store = ? AND id = ?
          `).run(
            JSON.stringify(mergedDetail), live.icon || '', live.version || null,
            live.content_rating || null, live.iap_range || null, store, id
          );
          detail = getAppDetail(store, id);
        }
      } catch { /* keep existing lightweight metadata */ }
    }
    return ctx.json(detail);
  }

  const row = db.prepare('SELECT * FROM apps WHERE store = ? AND id = ?').get(store, id);
  if (!row) return ctx.json({ error: 'Không tìm thấy game' }, 404);
  const app = rowToApp(row);

  if (action === 'enrich') {
    if (method === 'GET' && app.enrich) return ctx.json(app.enrich);
    if (method === 'GET') return ctx.json(null);
    let similar = [];
    let moreByDeveloper = [];
    if (store === 'gp') {
      try {
        const live = await fetchGooglePlayDetail(id, app.country || 'us');
        const simIds = (live.similar ?? []).map(s => s.id).filter(Boolean);
        const trackedIds = simIds.length
          ? new Set(db.prepare(`SELECT id FROM apps WHERE store = 'gp' AND id IN (${simIds.map(() => '?').join(',')})`).all(...simIds).map(r => r.id))
          : new Set();
        similar = (live.similar ?? []).map(s => ({ ...s, tracked: trackedIds.has(s.id) }));
      } catch { /* fallback */ }
    } else if (app.developer_id) {
      try {
        const devApps = await lookupAppStoreDeveloper(app.developer_id, app.country || 'us');
        moreByDeveloper = devApps.filter(d => d.id !== id).slice(0, 8).map(d => ({ id: d.id, title: d.title, icon: d.icon }));
      } catch { /* ignore */ }
    }
    if (!similar.length) {
      similar = db.prepare('SELECT * FROM apps WHERE store = ? AND genre = ? AND id != ? ORDER BY revenue_month DESC LIMIT 6').all(store, app.genre, id).map(r => {
        const g = rowToApp(r);
        return { id: g.id, title: g.title, icon: g.icon, url: g.url, genre: g.genre, released: g.released, downloads_daily: g.downloads_daily, revenue_month: g.revenue_month, downloads_month: g.downloads_month, tracked: true };
      });
    }
    const enrich = { fetchedAt: new Date().toISOString(), size: app.detail?.sizeBytes ? `${Math.round(app.detail.sizeBytes / 1_048_576)} MB` : null, similar, moreByDeveloper };
    db.prepare('UPDATE apps SET enrich_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(enrich), store, id);
    return ctx.json(enrich);
  }

  // Estimate providers answer under their own id: /api/apps/:store/:id/<provider id>.
  const prov = provider(action);
  if (prov && prov.mode !== 'batch') {
    if (prov.stores && !prov.stores.includes(store)) return ctx.json(prov.unsupported ?? null);
    const cached = parseJson(row[prov.column], null);
    if (cached && prov.isFresh?.(cached)) return ctx.json(cached);
    const found = (await prov.fetch([app])).get(`${store}:${id}`) ?? null;
    if (found) saveEstimate(prov, app, found);
    return ctx.json(found ?? cached);
  }

  if (action === 'meta-ads') return ctx.json(app.metaAds ?? { found: false });
  // GET (Admin) reads what the sync or an earlier click already bought; POST (Admin) buys it from AppstoreSpy.
  if (action === 'spy-monthly' || action === 'spy-daily' || action === 'spy-chart') {
    if (!ctx.isAdmin) return ctx.json({ error: SPY_CHART_VIEW_ADMIN_ONLY }, 403);
    if (method === 'GET') {
      return ctx.json(formatMonthlyPayload(app.monthly));
    }
    if (method === 'POST') {
      if (!ctx.isAdmin) return ctx.json({ error: SPY_CHART_ADMIN_ONLY }, 403);
      if (!hasSpyApiKey()) return ctx.json({ error: NO_SPY_KEY }, 400);
      try {
        const body = await ctx.readBody().catch(() => ({}));
        const force = Boolean(body?.force);
        let next;
        if (action === 'spy-chart') {
          next = await fetchAndSaveSpyChart(store, id, {
            includeDaily: (app.downloads_daily ?? app.spy?.downloads_daily ?? 0) > 0,
            force,
            source: 'detail',
            admin: ctx.userEmail,
          });
        } else if (action === 'spy-daily') {
          if (store !== 'gp') return ctx.json({ error: 'Lượt tải ngày chỉ hỗ trợ Google Play' }, 400);
          const prev = app.monthly ?? {};
          const resDaily = await fetchSpyDaily(id, { source: 'detail', admin: ctx.userEmail });
          // `fetchedAt` dates the months' axis, so a daily-only fetch leaves it as it was.
          next = { ...prev, fetchedAt: prev.fetchedAt ?? resDaily.fetchedAt, daily: resDaily.daily, dailyFetchedAt: resDaily.fetchedAt };
          db.prepare('UPDATE apps SET monthly_json = ? WHERE store = ? AND id = ?').run(JSON.stringify(next), store, id);
        } else {
          // Same rule as spy-chart: bought when missing or over a week old, otherwise read back from the database.
          next = await fetchAndSaveSpyChart(store, id, { includeDaily: false, source: 'detail', admin: ctx.userEmail });
        }
        return ctx.json(formatMonthlyPayload(next));
      } catch (err) {
        return ctx.json({ error: err.message }, err.status || 502);
      }
    }
  }

  if (action === 'developer') {
    const base = getDeveloper(store, id);
    if (store === 'ios' && app.developer_id) {
      try {
        const liveApps = await lookupAppStoreDeveloper(app.developer_id, app.country || 'us');
        const byId = new Map(base.games.map(g => [g.id, g]));
        for (const la of liveApps) {
          if (!byId.has(la.id)) base.games.push({ id: la.id, title: la.title, icon: la.icon, url: la.url, genre: la.genre, released: la.released, tracked: false });
        }
      } catch { /* ignore */ }
    }
    return ctx.json(base);
  }

  if (action === 'refresh' && method === 'POST') {
    if (!ctx.isOwner) return ctx.json({ error: 'Chỉ Owner được phép làm mới dữ liệu' }, 403);
    try { await importRealApp(store, id, app.country || 'us', { admin: ctx.userEmail, source: 'refresh' }); return ctx.json({ ok: true, errors: [] }); }
    catch (err) { return ctx.json({ ok: false, errors: [err.message] }); }
  }

  if (action === 'delete' && method === 'POST') {
    if (!ctx.isOwner) return ctx.json({ error: 'Chỉ Owner được phép xoá game' }, 403);
    db.prepare('DELETE FROM apps WHERE store = ? AND id = ?').run(store, id);
    db.prepare('DELETE FROM pairs WHERE (gp_id = ? AND ? = "gp") OR (ios_id = ? AND ? = "ios")').run(id, store, id, store);
    return ctx.json({ ok: true });
  }

  return false;
}

export const routes = [
  // Lists: open to every authorized user (a visitor's without the 12-month charts, see chartsForAdminsOnly).
  {
    method: 'GET', path: /^\/api\/apps$/, handler: ctx => {
      const out = listApps(ctx.searchParams, ctx.userEmail);
      return out.error ? ctx.json({ error: out.error }, out.status ?? 400) : ctx.json(out);
    },
  },
  { method: 'GET', path: /^\/api\/signals$/, handler: ctx => ctx.json(listSignals(ctx.searchParams)) },
  { method: 'GET', path: /^\/api\/waves$/, handler: ctx => ctx.json(listWaves(ctx.searchParams.get('kind') === 'app' ? 'app' : 'game')) },
  { method: 'GET', path: /^\/api\/linked$/, handler: ctx => ctx.json(listLinked()) },

  // App detail & live on-demand sources
  { method: 'POST', path: /^\/api\/apps\/batch-monthly$/, handler: batchMonthly },
  { path: /^\/api\/apps\/(gp|ios)\/([^/]+)(?:\/([a-z-]+))?$/, handler: appRoute },

  // Search & track
  {
    method: 'GET', path: /^\/api\/find$/, handler: ctx => {
      const rawQ = (ctx.searchParams.get('q') ?? '').trim();
      const idMatch = rawQ.match(/[?&]id=([\w.]+)/) ?? rawQ.match(/\/id(\d+)/);
      const q = idMatch ? idMatch[1] : rawQ;
      const ql = q.toLowerCase();
      const exactRows = db.prepare(`
        SELECT store, id, title, developer, icon, released, revenue_month, downloads_month
        FROM apps WHERE id = ? LIMIT 4
      `).all(q);
      const fts = toFtsQuery(q);
      const ftsRows = fts
        ? db.prepare(`
            SELECT a.store, a.id, a.title, a.developer, a.icon, a.released, a.revenue_month, a.downloads_month
            FROM apps_fts f
            JOIN apps a ON a.rowid = f.rowid
            WHERE apps_fts MATCH ?
            ORDER BY a.revenue_month DESC, a.downloads_month DESC
            LIMIT 40
          `).all(fts)
        : [];
      const seen = new Set();
      const merged = [];
      for (const a of [...exactRows, ...ftsRows]) {
        const k = `${a.store}:${a.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        merged.push({
          store: a.store, id: a.id, title: a.title, developer: a.developer, icon: a.icon,
          released: a.released, revenue_month: a.revenue_month, downloads_month: a.downloads_month,
          exact: a.id.toLowerCase() === ql,
        });
        if (merged.length >= 40) break;
      }
      return ctx.json({ q, rows: merged });
    },
  },
  { method: 'GET', path: /^\/api\/orb-find$/, handler: ctx => ctx.json({ rows: [] }) },
  {
    method: 'POST', path: /^\/api\/discover$/, handler: async ctx => {
      if (!ctx.isAdmin) return ctx.json({ error: 'Chỉ Admin trở lên được tìm kiếm mở rộng' }, 403);
      const { name, ids, store, limit } = await ctx.readBody();
      const term = String(name || ids?.[0] || '').trim();
      if (!term) return ctx.json({ rows: [] });
      let found = [];
      if (hasSpyApiKey()) {
        try {
          found = await searchSpyApps(store, { name, ids, limit: limit || 30, admin: ctx.userEmail });
        } catch {
          found = [];
        }
      }
      if (!found.length) {
        if (store === 'ios') {
          found = /^\d{6,}$/.test(term) ? [...(await lookupAppStoreBatch([term])).values()] : await searchAppStore(term, 'us', 15);
        } else {
          if (/^[a-z][\w.]*\.[\w.]+$/i.test(term)) { try { found = [await fetchGooglePlayDetail(term, 'us')]; } catch { found = []; } }
          else found = await searchGooglePlay(term, 'us');
        }
      }
      const foundIds = found.map(r => String(r.id)).filter(Boolean);
      const tracked = foundIds.length
        ? new Set(db.prepare(`SELECT id FROM apps WHERE store = ? AND id IN (${foundIds.map(() => '?').join(',')})`).all(store, ...foundIds).map(r => r.id))
        : new Set();
      return ctx.json({ rows: found.map(r => ({ id: r.id, title: r.title, developer: r.developer, icon: r.icon, released: r.released || null, revenue_month: r.revenue_month || 0, downloads_month: r.downloads_month || 0, tracked: tracked.has(r.id) })) });
    },
  },
  {
    method: 'POST', path: /^\/api\/(?:discover\/import|track)$/, handler: async ctx => {
      if (!ctx.isAdmin) return ctx.json({ error: 'Chỉ Admin trở lên được thêm game' }, 403);
      const { store, id, country } = await ctx.readBody();
      try {
        const detail = await importRealApp(store, id, country || 'us', { admin: ctx.userEmail, source: 'import' });
        return ctx.json({ ok: true, detailError: null, game: { ...detail.app, tracked: true } });
      } catch (err) {
        return ctx.json({ ok: false, detailError: err.message, error: err.message }, ctx.pathname === '/api/track' ? 500 : 200);
      }
    },
  },

  // Owner only: pairing of the two stores, and the spy credit ledger.
  {
    method: 'POST', path: /^\/api\/pair$/, role: 'owner', handler: async ctx => {
      const { gp, ios } = await ctx.readBody();
      if (!gp || !ios) return ctx.json({ error: 'Thiếu ID Google Play hoặc App Store' }, 400);
      db.prepare("INSERT OR REPLACE INTO pairs (gp_id, ios_id, status, pair_group) VALUES (?, ?, 'paired', 'near')").run(gp, ios);
      return ctx.json({ ok: true });
    },
  },
  {
    method: 'POST', path: /^\/api\/split$/, role: 'owner', handler: async ctx => {
      const { gp, ios } = await ctx.readBody();
      db.prepare("UPDATE pairs SET status = 'split' WHERE gp_id = ? AND ios_id = ?").run(gp, ios);
      return ctx.json({ ok: true });
    },
  },
  {
    method: 'GET', path: /^\/api\/pair-check$/, role: 'owner',
    handler: ctx => ctx.json({ rows: db.prepare("SELECT gp_id AS gp, ios_id AS ios, pair_group AS \"group\" FROM pairs WHERE status = 'candidate'").all() }),
  },
  {
    method: 'POST', path: /^\/api\/pair-check$/, role: 'owner', handler: async ctx => {
      const { gp, ios, verdict } = await ctx.readBody();
      db.prepare('UPDATE pairs SET status = ? WHERE gp_id = ? AND ios_id = ?').run(verdict === 'pair' ? 'paired' : 'split', gp, ios);
      return ctx.json({ ok: true });
    },
  },
  { method: 'GET', path: /^\/api\/pair-check\/signals$/, role: 'owner', handler: ctx => ctx.json({ description: 0.35, screenshots: 1, studioPairs: 0 }) },
  { method: 'GET', path: /^\/api\/spy\/credits$/, role: 'owner', handler: async ctx => ctx.json(await fetchSpyCredits({ fresh: ctx.searchParams.get('fresh') === '1' })) },
  { method: 'GET', path: /^\/api\/spy\/credits\/log$/, role: 'owner', handler: ctx => ctx.json({ rows: db.prepare('SELECT * FROM credit_log ORDER BY id DESC LIMIT 100').all() }) },
].map(chartsForAdminsOnly);
