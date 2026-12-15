// Steam top games: SteamSpy (top100in2weeks / top100forever / Indie) + Steam Charts API (most played, CCU) + SteamSpy appdetails tags.
import { fetchJsonSafe, parseOwnersMid, reviewSummaryFromCounts } from '../util.js';

async function fetchSteamTopGames(limit = 100) {
  const [spy2w, spyForever, spyIndie, mostPlayedJson, ccuJson] = await Promise.all([
    fetchJsonSafe('https://steamspy.com/api.php?request=top100in2weeks'),
    fetchJsonSafe('https://steamspy.com/api.php?request=top100forever'),
    fetchJsonSafe('https://steamspy.com/api.php?request=genre&genre=Indie'),
    fetchJsonSafe('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/'),
    fetchJsonSafe('https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/'),
  ]);

  if (!spy2w && !spyForever && !spyIndie) {
    throw new Error('Không kết nối được SteamSpy / Steam Charts API');
  }

  const mostPlayedMap = new Map();
  for (const r of mostPlayedJson?.response?.ranks ?? []) {
    mostPlayedMap.set(String(r.appid), {
      rank: r.rank,
      lastWeek: r.last_week_rank ?? null,
      peak: r.peak_in_game || 0,
    });
  }

  const liveCcuMap = new Map();
  for (const r of ccuJson?.response?.ranks ?? []) {
    liveCcuMap.set(String(r.appid), {
      rank: r.rank,
      ccu: r.concurrent_in_game || r.peak_in_game || 0,
      peak: r.peak_in_game || 0,
    });
  }

  // Merge pools: top100in2weeks (trending/top), top100forever (top), Indie top 40 (indie)
  const merged = new Map();
  const addPool = (obj, listHint, cap) => {
    if (!obj || typeof obj !== 'object') return;
    const entries = Object.values(obj)
      .filter(g => g && g.appid && g.name)
      .sort((a, b) => (b.ccu || 0) - (a.ccu || 0))
      .slice(0, cap);
    for (const g of entries) {
      const id = String(g.appid);
      if (!merged.has(id)) {
        merged.set(id, { raw: g, lists: new Set([listHint]) });
      } else {
        merged.get(id).lists.add(listHint);
      }
    }
  };

  addPool(spy2w, 'trending', 65);
  addPool(spyForever, 'top', 45);
  addPool(spyIndie, 'indie', 40);

  const list = [...merged.values()]
    .map(({ raw: g, lists }) => {
      const id = String(g.appid);
      const price = Number(g.price || 0) / 100;
      const owners = parseOwnersMid(g.owners);
      const mp = mostPlayedMap.get(id);
      const live = liveCcuMap.get(id);
      const ccu = Math.max(live?.peak || 0, live?.ccu || 0, mp?.peak || 0, Number(g.ccu || 0));
      const revCount = (g.positive || 0) + (g.negative || 0);
      const { summary, tone } = reviewSummaryFromCounts(g.positive, g.negative);
      // Gross revenue estimate (owners * price * 0.65 regional discount; F2P estimated by CCU)
      const revenueEst = price > 0 ? Math.round(owners * price * 0.65) : Math.round(ccu * 450);

      let listType = 'top';
      if (lists.has('indie') && !mp) listType = 'indie';
      else if (lists.has('indie') && price > 0 && price <= 30) listType = 'indie';
      else if (mp && mp.rank <= 40) listType = 'top';
      else if (lists.has('trending')) listType = 'trending';

      const ranks = [];
      if (mp) {
        const delta = mp.lastWeek ? mp.lastWeek - mp.rank : null;
        ranks.push({ country: 'us', chart: 'Most Played (Steam Charts)', rank: mp.rank, delta });
      }
      if (live) {
        ranks.push({ country: 'us', chart: 'Concurrent Players (Live)', rank: live.rank, delta: null });
      }

      return {
        id,
        title: g.name,
        developer: g.developer || g.publisher || 'Unknown',
        list_type: listType,
        capsule: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/capsule_231x87.jpg`,
        hero: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`,
        released: null,
        price,
        review_summary: summary,
        review_tone: tone,
        review_count: revCount,
        tags: lists.has('indie') ? ['Indie'] : [],
        ccu,
        owners_est: owners,
        revenue_est: revenueEst,
        ranks,
        screenshots: [
          `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`,
          `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/capsule_616x353.jpg`,
        ],
        description: `${g.name} phát triển bởi ${g.developer || g.publisher || 'Unknown'}. Đánh giá trên Steam: ${summary} (${revCount.toLocaleString('en-US')} đánh giá), CCU đỉnh: ${ccu.toLocaleString('en-US')}. Xem biểu đồ lịch sử người chơi và giá trực tiếp trên SteamDB.`,
      };
    })
    .sort((a, b) => (b.ccu - a.ccu) || (b.revenue_est - a.revenue_est))
    .slice(0, limit);

  // Enrich top 30 with real tags from SteamSpy appdetails
  for (let i = 0; i < Math.min(30, list.length); i += 5) {
    await Promise.all(list.slice(i, i + 5).map(async g => {
      const d = await fetchJsonSafe(`https://steamspy.com/api.php?request=appdetails&appid=${g.id}`, 8000);
      if (!d) return;
      if (d.tags && typeof d.tags === 'object') {
        g.tags = Object.entries(d.tags).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
      }
      if (d.genre && !g.tags.length) g.tags = String(d.genre).split(',').map(s => s.trim()).filter(Boolean);
    }));
  }

  return list;
}

export default {
  id: 'steam-top',
  label: 'Steam · SteamSpy · Steam Charts',
  order: 10,
  timeoutMs: 180000,
  fetch: () => fetchSteamTopGames(100),
};
