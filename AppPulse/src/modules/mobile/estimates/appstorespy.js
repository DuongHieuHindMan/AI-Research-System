// AppstoreSpy (paid, needs APPSTORESPY_API_KEY in .env): revenue and download estimates of the apps a sync or an import collects.
// Its catalogue expansion, 12-month charts and credit ledger are not answers about a given app list: see ../sync.js.
import { fetchSpyAppById, fetchSpyBatchMetrics, spyEnabled } from '../lib/appstorespy.js';
import { appKey, STORES } from '../util.js';

export default {
  id: 'appstorespy',
  label: 'AppstoreSpy',
  order: 15, // after Sensor Tower (the row writer prefers these figures), before app-ads.txt (it may know the website)
  mode: 'batch', // never on demand: /api/apps/:store/:id/appstorespy would let any user spend credits
  task: 'metrics',
  phase: 'Lấy doanh thu/lượt tải (AppstoreSpy)',
  // Off without a key, or when the sync names another paid source. An import (no options) only needs the key.
  enabled: ctx => spyEnabled(ctx?.options),

  // ctx.source set = import/refresh of single apps (1 credit each, logged under that source and ctx.admin);
  // otherwise a sync: one query per 100 apps of a store.
  async fetch(apps, progress, ctx = {}) {
    const found = new Map();
    if (ctx.source) {
      for (const a of apps) {
        const sp = await fetchSpyAppById(a.store, a.id, { country: ctx.country, source: ctx.source, admin: ctx.admin }).catch(() => null);
        if (sp) found.set(appKey(a), sp);
      }
      return found;
    }
    await Promise.all(STORES.map(async store => {
      const ids = apps.filter(a => a.store === store).map(a => a.id);
      for (const [id, sp] of await fetchSpyBatchMetrics(store, ids, { country: ctx.country, source: 'sync:metrics' })) found.set(`${store}:${id}`, sp);
    }));
    return found;
  },

  // The row writers read a.spy (sync) and a.appstorespy (import: icon, dates and rating fallbacks).
  apply(a, sp) {
    a.appstorespy = sp;
    a.spy = sp.spy;
    if (sp.revenue_month) a.revenue_month = sp.revenue_month;
    if (sp.revenue_lifetime) a.revenue_lifetime = sp.revenue_lifetime;
    if (sp.downloads_month) a.downloads_month = sp.downloads_month;
    if (sp.downloads_lifetime != null) a.downloads_lifetime = sp.downloads_lifetime;
    // Google Play only: the App Store publishes neither an install count nor daily installs.
    if (a.store === 'gp' && sp.downloads_exact != null) a.downloads_exact = sp.downloads_exact;
    if (a.store === 'gp' && sp.downloads_daily != null) a.downloads_daily = sp.downloads_daily;
    if (!a.website_url && sp.website_url) a.website_url = sp.website_url;
  },

  metrics: ({ spy }) => ({
    revenue_month: spy.revenue_month,
    revenue_lifetime: spy.revenue_lifetime,
    downloads_month: spy.downloads_month,
    downloads_lifetime: spy.downloads_lifetime,
    downloads_exact: spy.downloads_exact,
    downloads_daily: spy.downloads_daily,
  }),
};
