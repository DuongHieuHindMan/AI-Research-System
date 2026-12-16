// Markan (markan.games): lifetime sales and net revenue of a Steam game as ESTIMATED RANGES, read from the game page's
// description ("an estimated 20M-100M copies sold on Steam, $539M-$2.7B net revenue ... 771,633 reviews (96% positive)").
// There is no JSON (the site is a static Astro build for a Google Sheets add-in) and one request is one page (~90 KB, a Cloudflare
// Function hit for them: their robots.txt asks crawlers that bring no visitors to stay away), so this takes only the first
// APPPULSE_MARKAN_GAMES (default 30) games of Valve's Most Played chart, 1.5 s apart, and /games/<appid>/ redirects to the slug page.
// A page whose description holds no estimate is skipped; if none of the pages parse, the source fails (layout changed).
import { parseRange } from '../../../lib/gamedata.js';
import { decode, getJson, knob, sleep, UA } from '../util.js';

const GAMES = knob('APPPULSE_MARKAN_GAMES', 30);
const PAUSE_MS = knob('APPPULSE_MARKAN_PAUSE_MS', 1500);
const MOST_PLAYED = 'https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/';

/** A game page's HTML -> { title, copies: [min, max], revenue: [min, max] | null } or null when it has no estimate. */
export function parse(html) {
  const d = decode(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
  const m = d.match(/^(.+?): an estimated ([\d.]+[KMBT]?)[–-]([\d.]+[KMBT]?) copies sold on Steam(?:, \$([\d.]+[KMBT]?)[–-]\$([\d.]+[KMBT]?) net revenue)?/);
  if (!m) return null;
  const copies = parseRange(`${m[2]}–${m[3]}`), revenue = m[4] ? parseRange(`${m[4]}–${m[5]}`) : null;
  return copies ? { title: m[1], copies, revenue } : null;
}

export default {
  id: 'markan', label: 'Markan', order: 80, timeoutMs: 180000,
  async fetch() {
    const ranks = (await getJson(MOST_PLAYED))?.response?.ranks;
    if (!Array.isArray(ranks) || !ranks.length) throw new Error('Markan: không lấy được Most Played để chọn game');
    const items = [], metrics = [];
    let lastError;
    for (const [i, r] of ranks.slice(0, Number.isFinite(GAMES) ? GAMES : ranks.length).entries()) {
      if (i) await sleep(PAUSE_MS);
      const id = String(r.appid);
      try {
        const res = await fetch(`https://markan.games/games/${id}/`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`HTTP ${res.status} markan.games/games/${id}`);
        const g = parse(await res.text());
        if (!g) continue;
        items.push({ id, title: g.title, copies_est: Math.round((g.copies[0] + g.copies[1]) / 2), links: { markan: res.url } });
        const add = (metric, value) => metrics.push({ game_id: id, metric, value, kind: 'band' });
        add('copies_sold_min', g.copies[0]); add('copies_sold_max', g.copies[1]);
        if (g.revenue) { add('revenue_net_min', g.revenue[0]); add('revenue_net_max', g.revenue[1]); }
      } catch (err) { lastError = err; }
    }
    if (!items.length) throw lastError ?? new Error('Markan: không đọc được ước lượng nào (trang đổi cấu trúc?)');
    return { items, metrics };
  },
};
