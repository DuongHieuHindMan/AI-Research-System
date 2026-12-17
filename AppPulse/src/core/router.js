// Dispatches /api/* requests to routes declared by platform modules, and serves the platform manifest.
import { platforms } from './registry.js';
import { genericRoutes } from './generic.js';

const routesOf = p => p.routes ?? (p.sync?.save ? [] : genericRoutes(p));

const DENIED = {
  admin: 'Chỉ Admin trở lên được phép',
  owner: 'Chỉ Owner được phép truy cập tính năng này',
};

/**
 * ctx: { req, res, pathname, method, searchParams, auth, userEmail, isOwner, isAdmin, readBody, json(body, status) }.
 * Returns true when a module route answered.
 */
export async function dispatchPlatformRoute(ctx) {
  for (const p of platforms()) {
    for (const r of routesOf(p)) {
      if (r.method && r.method !== ctx.method) continue;
      const match = ctx.pathname.match(r.path);
      if (!match) continue;
      if ((r.role === 'owner' && !ctx.isOwner) || (r.role === 'admin' && !ctx.isAdmin)) {
        ctx.json({ error: DENIED[r.role] }, 403);
        return true;
      }
      // A handler that returns false declines: the next matching route, then the caller's own chain, gets the request.
      if ((await r.handler({ ...ctx, match, platform: p })) === false) continue;
      return true;
    }
  }
  return false;
}

/** What the frontend needs to build its sections without a hardcoded platform list. */
export function manifest() {
  return platforms().map(p => ({
    id: p.id,
    label: p.label,
    order: p.order ?? 100,
    api: p.api,
    icon: p.icon ?? null,
    section: p.section !== false,
    games: p.inAllGames !== false,   // false = not games (e.g. trend feeds): kept out of game totals
    ui: p.ui ?? null,
    columns: p.columns ?? [],
    metricLabels: p.metricLabels ?? {},   // names for metrics without a column
    syncLabel: p.sync?.label ?? `Đồng bộ ${p.label}`,
    syncable: p.sources.length > 0 && p.free !== false,
    sources: p.sources.map(s => ({ id: s.id, label: s.label })),
  }));
}
