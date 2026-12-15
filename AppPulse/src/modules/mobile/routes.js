// Every mobile endpoint (moved from server.js): JSON, status codes, messages and role checks are unchanged.
import { db, getSetting, parseJson } from '../../db.js';
import { lookupAppStoreBatch, lookupAppStoreDeveloper, searchAppStore } from './lib/appstore.js';
import { fetchGooglePlayDetail, searchGooglePlay } from './lib/googleplay.js';
import { provider, saveEstimate } from './estimates.js';
import { getAppDetail, getDeveloper, listApps, listLinked, listSignals, listWaves, rowToApp } from './repo.js';
import { importRealApp } from './sync.js';

// /api/apps/(gp|ios)/:id[/action]. Returns false when nothing here answers, so the app-level chain decides (403 or 404).
async function appRoute(ctx) {
  const { method } = ctx;
  const store = ctx.match[1];
  const id = decodeURIComponent(ctx.match[2]);
  const action = ctx.match[3] || null;

  if (!action && method === 'GET') {
    const detail = getAppDetail(store, id);
    if (!detail) return ctx.json({ error: 'Không tìm thấy game trong database' }, 404);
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
        const trackedIds = new Set(db.prepare("SELECT id FROM apps WHERE store = 'gp'").all().map(r => r.id));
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
  if (action === 'spy-monthly' || action === 'spy-daily') {
    const monthly = app.monthly;
    if (!monthly) return ctx.json({ available: false });
    const dailyPts = monthly.daily?.ipd ? monthly.daily.ipd.map((ipd, i) => ({
      date: new Date(Date.parse(`${monthly.daily.start}T00:00:00Z`) + i * monthly.daily.step * 86_400_000).toISOString().slice(0, 10), ipd,
    })) : [];
    return ctx.json({ available: true, fetchedAt: monthly.fetchedAt, months: monthly.months ?? [], daily: dailyPts });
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
    try { await importRealApp(store, id, app.country || 'us'); return ctx.json({ ok: true, errors: [] }); }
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
  // Lists: open to every authorized user.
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
  { path: /^\/api\/apps\/(gp|ios)\/([^/]+)(?:\/([a-z-]+))?$/, handler: appRoute },

  // Search & track
  {
    method: 'GET', path: /^\/api\/find$/, handler: ctx => {
      const rawQ = (ctx.searchParams.get('q') ?? '').trim();
      const idMatch = rawQ.match(/[?&]id=([\w.]+)/) ?? rawQ.match(/\/id(\d+)/);
      const q = idMatch ? idMatch[1] : rawQ;
      const ql = q.toLowerCase();
      const rows = db.prepare('SELECT * FROM apps').all().map(rowToApp)
        .filter(a => a.title.toLowerCase().includes(ql) || a.id.toLowerCase().includes(ql) || a.developer.toLowerCase().includes(ql))
        .slice(0, 40)
        .map(a => ({ store: a.store, id: a.id, title: a.title, developer: a.developer, icon: a.icon, released: a.released, revenue_month: a.revenue_month, downloads_month: a.downloads_month, exact: a.id.toLowerCase() === ql }));
      return ctx.json({ q, rows });
    },
  },
  { method: 'GET', path: /^\/api\/orb-find$/, handler: ctx => ctx.json({ rows: [] }) },
  {
    method: 'POST', path: /^\/api\/discover$/, handler: async ctx => {
      if (!ctx.isAdmin) return ctx.json({ error: 'Chỉ Admin trở lên được tìm kiếm mở rộng' }, 403);
      const { name, ids, store } = await ctx.readBody();
      const term = String(name || ids?.[0] || '').trim();
      if (!term) return ctx.json({ rows: [] });
      const tracked = new Set(db.prepare('SELECT id FROM apps WHERE store = ?').all(store).map(r => r.id));
      let found = [];
      if (store === 'ios') {
        found = /^\d{6,}$/.test(term) ? [...(await lookupAppStoreBatch([term])).values()] : await searchAppStore(term, 'us', 15);
      } else {
        if (/^[a-z][\w.]*\.[\w.]+$/i.test(term)) { try { found = [await fetchGooglePlayDetail(term, 'us')]; } catch { found = []; } }
        else found = await searchGooglePlay(term, 'us');
      }
      return ctx.json({ rows: found.map(r => ({ id: r.id, title: r.title, developer: r.developer, icon: r.icon, released: r.released || null, revenue_month: r.revenue_month || 0, downloads_month: r.downloads_month || 0, tracked: tracked.has(r.id) })) });
    },
  },
  {
    method: 'POST', path: /^\/api\/(?:discover\/import|track)$/, handler: async ctx => {
      if (!ctx.isAdmin) return ctx.json({ error: 'Chỉ Admin trở lên được thêm game' }, 403);
      const { store, id, country } = await ctx.readBody();
      try {
        const detail = await importRealApp(store, id, country || 'us');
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
  { method: 'GET', path: /^\/api\/spy\/credits$/, role: 'owner', handler: ctx => ctx.json(getSetting('credits', { remaining: 0 })) },
  { method: 'GET', path: /^\/api\/spy\/credits\/log$/, role: 'owner', handler: ctx => ctx.json({ rows: db.prepare('SELECT * FROM credit_log ORDER BY id DESC LIMIT 100').all() }) },
];
