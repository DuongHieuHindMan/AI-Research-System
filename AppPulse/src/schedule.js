// Scheduled syncs (moved from main's src/sync.js when merging the platform-module refactor): the server calls
// runScheduledSyncsIfDue every 30 minutes. It uses the app-level runRealSync / runFreeSourcesSync and the mobile
// module's AppstoreSpy helpers, so it lives here rather than in src/sync.js, which names no platform.
import { db, getSetting, parseJson, setSetting } from './db.js';
import { runFreeSourcesSync, runRealSync, syncState } from './sync.js';
import { fetchSpyCredits, hasSpyApiKey } from './modules/mobile/lib/appstorespy.js';
import { syncTopMonthlyCharts } from './modules/mobile/sync.js';

export { getDailyRefreshConfig, runDailyRefreshIfDue } from './modules/mobile/sync.js';

// ---------- Scheduled syncs: free sources daily, AppstoreSpy every 3 days, 12-month charts monthly ----------
// Free sources (WeChat/Douyin, Steam, web, console, trends) cost nothing. The AppstoreSpy run (~140 credits
// a country) includes them too. The monthly job only refreshes charts older than a month, at most `monthlyLimit` apps.
// Nothing that costs credits runs while the balance is at or below `minReserve`.

const SCHEDULE_DEFAULTS = {
  enabled: true,
  hour: 6,
  spyEveryDays: 3,
  monthlyEveryDays: 30,
  monthlyLimit: 0, // charts are fetched only from their "Xem biểu đồ" button (user, 16/12/2026); above 0 the schedule refreshes that many old ones
  minReserve: 1000,
  countries: ['us'],
  lastFree: null,
  lastSpy: null,
  lastMonthly: null,
};

// The last AppstoreSpy run counts as the start of the weekly cycle, so turning the schedule on spends nothing at once.
function lastSpyRunDay() {
  for (const r of db.prepare('SELECT started_at, options_json FROM sync_runs ORDER BY id DESC LIMIT 50').all()) {
    if (parseJson(r.options_json, {})?.source === 'spy') return new Date(r.started_at).toLocaleDateString('en-CA');
  }
  return null;
}

// First read stores the starting points (last AppstoreSpy run, today for the charts) so the cycles count from them.
export function getScheduleConfig() {
  let saved = getSetting('schedule', null);
  if (!saved) {
    saved = { lastSpy: lastSpyRunDay(), lastMonthly: new Date().toLocaleDateString('en-CA') };
    setSetting('schedule', saved);
  }
  return { ...SCHEDULE_DEFAULTS, ...saved };
}

let scheduling = false;

/** Called every 30 minutes by the server: runs whatever is due, one job after another. Each day is marked before its run so a crash cannot loop. */
export async function runScheduledSyncsIfDue() {
  const cfg = getScheduleConfig();
  const today = new Date().toLocaleDateString('en-CA');
  if (!cfg.enabled || scheduling || syncState.running || new Date().getHours() < cfg.hour) return null;

  const daysAgo = day => (day ? Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000) : Infinity);
  const spyDue = hasSpyApiKey() && daysAgo(cfg.lastSpy) >= cfg.spyEveryDays;
  const monthlyDue = hasSpyApiKey() && cfg.monthlyLimit > 0 && daysAgo(cfg.lastMonthly) >= cfg.monthlyEveryDays;
  const freeDue = cfg.lastFree !== today;
  if (!spyDue && !monthlyDue && !freeDue) return null;

  scheduling = true;
  const save = patch => setSetting('schedule', { ...getScheduleConfig(), ...patch });
  const out = { at: new Date().toISOString() };
  try {
    out.credits = spyDue || monthlyDue
      ? (await fetchSpyCredits({ fresh: true }).catch(() => ({ remaining: null }))).remaining
      : null;
    const creditsOk = out.credits == null || out.credits > cfg.minReserve;
    if ((spyDue || monthlyDue) && !creditsOk) out.skipped = `credits ${out.credits} <= reserve ${cfg.minReserve}`;

    if (spyDue && creditsOk) {
      save({ lastSpy: today, lastFree: today });
      const st = await runRealSync({ countries: cfg.countries, stores: ['gp', 'ios'], limitPerChart: 35, source: 'spy' });
      out.spy = { errors: st.errors, error: st.error };
    } else if (freeDue) {
      save({ lastFree: today });
      const st = await runFreeSourcesSync();
      out.free = { errors: st.errors, error: st.error };
    }

    if (monthlyDue && creditsOk) {
      save({ lastMonthly: today });
      const staleBefore = new Date(Date.now() - cfg.monthlyEveryDays * 86_400_000).toISOString();
      const res = await syncTopMonthlyCharts({ limit: cfg.monthlyLimit, dailyLimit: 0, staleBefore });
      out.monthly = { ok: res.ok, asked: res.asked, errors: res.errors };
    }

    save({ last: out });
    console.log('Scheduled sync:', JSON.stringify(out));
    return out;
  } catch (err) {
    console.error('Scheduled sync failed:', err.message);
    save({ last: { ...out, error: err.message } });
    return null;
  } finally {
    scheduling = false;
  }
}

