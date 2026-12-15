import { UA, toIsoDay } from '../util.js';

async function fetchNintendoSwitchGames(limit) {
  const urls = [
    {
      chart: 'Nintendo Switch New & Popular',
      url: `https://searching.nintendo-europe.com/en/select?q=*&fq=${encodeURIComponent('type:GAME AND system_type:nintendoswitch* AND price_sorting_f:[0 TO 100]')}&sort=${encodeURIComponent('date_from desc')}&start=0&rows=25&wt=json`,
    },
    {
      chart: 'Nintendo Switch Deals',
      url: `https://searching.nintendo-europe.com/en/select?q=*&fq=${encodeURIComponent('type:GAME AND system_type:nintendoswitch* AND price_has_discount_b:true AND price_sorting_f:[0.01 TO 100]')}&sort=${encodeURIComponent('price_discount_percentage_f desc')}&start=0&rows=20&wt=json`,
    },
  ];

  const out = [];
  const seen = new Set();

  for (const src of urls) {
    try {
      const r = await fetch(src.url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const j = await r.json();
      const docs = j?.response?.docs ?? [];
      docs.forEach((d, idx) => {
        const id = String(d.fs_id || d.nsuid_txt?.[0] || '');
        if (!id || !d.title || seen.has(id)) return;
        seen.add(id);
        const price = typeof d.price_lowest_f === 'number' && d.price_lowest_f >= 0 ? d.price_lowest_f : (typeof d.price_sorting_f === 'number' && d.price_sorting_f >= 0 ? d.price_sorting_f : 0);
        const basePrice = typeof d.price_regular_f === 'number' && d.price_regular_f >= 0 ? d.price_regular_f : price;
        const discount = Number(d.price_discount_percentage_f || 0);
        const genres = Array.isArray(d.pretty_game_categories_txt) ? d.pretty_game_categories_txt
          : Array.isArray(d.game_categories_txt) ? d.game_categories_txt.map(s => s.charAt(0).toUpperCase() + s.slice(1))
            : ['Switch'];
        const released = toIsoDay(d.date_from || d.dates_released_dts?.[0]);
        const cover = d.image_url_sq_s || d.image_url || '';
        const hero = d.image_url_h2x1_s || cover;
        out.push({
          platform: 'nintendo',
          id,
          title: d.title,
          publisher: d.publisher || 'Nintendo',
          genre: genres[0] || 'Switch',
          sub_platforms: ['Nintendo Switch'],
          cover,
          hero,
          released,
          price: Math.round(price * 100) / 100,
          base_price: Math.round(basePrice * 100) / 100,
          discount_pct: Math.round(discount),
          currency: 'GBP',
          score: null,
          ratings: null,
          rank: idx + 1,
          chart: src.chart,
          store_url: d.url ? `https://www.nintendo.com${d.url}` : 'https://www.nintendo.com/en-gb/',
          tags: [...genres.slice(0, 3), discount > 0 ? `-${Math.round(discount)}%` : null, price === 0 ? 'Free' : null].filter(Boolean),
          screenshots: [hero, cover].filter(Boolean),
          description: String(d.excerpt || d.product_catalog_description_s || '').trim(),
        });
      });
    } catch {
      // keep partial
    }
  }
  return out.slice(0, limit);
}

export default {
  id: 'nintendo',
  label: 'Nintendo Switch eShop',
  order: 30,
  fetch: () => fetchNintendoSwitchGames(40),
};
