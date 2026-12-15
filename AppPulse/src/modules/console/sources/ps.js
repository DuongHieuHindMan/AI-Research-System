import { UA, parsePriceUsd, parseDiscountPct } from '../util.js';

async function fetchPlayStationGames(limit) {
  // Official US PS Store "All Games / Latest" & "PS5 Games" categories
  const categories = [
    { id: '4cbf39e2-5749-4970-ba81-93a489e4570c', chart: 'PS Store Trending', size: 24 },
    { id: 'd71e8e6d-0940-4e03-bd02-404fc7d31a31', chart: 'PS Store Free-to-Play', size: 16 },
  ];
  const hash = '9845afc0dbaab4965f6563fffc703f588c8e76792000e8610843b8d3ee9c4c09';
  const out = [];
  const seen = new Set();

  for (const cat of categories) {
    const url = 'https://web.np.playstation.com/api/graphql/v1/op?operationName=categoryGridRetrieve'
      + `&variables=${encodeURIComponent(JSON.stringify({ id: cat.id, pageArgs: { size: cat.size, offset: 0 }, sortBy: null, filterBy: [], facetOptions: [] }))}`
      + `&extensions=${encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: hash } }))}`;
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': UA, 'x-psn-store-locale-override': 'en-US', 'content-type': 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const prods = j?.data?.categoryGridRetrieve?.products ?? [];
      prods.forEach((p, idx) => {
        if (!p?.id || !p?.name || seen.has(p.id)) return;
        seen.add(p.id);
        const media = p.media ?? [];
        const cover = media.find(m => m.role === 'GAMEHUB_COVER_ART' || m.role === 'EDITION_KEY_ART' || m.role === 'MASTER')?.url || media[0]?.url || '';
        const hero = media.find(m => m.role === 'FOUR_BY_THREE_BANNER' || m.role === 'BACKGROUND')?.url || cover;
        const basePrice = parsePriceUsd(p.price?.basePrice);
        const salePrice = p.price?.isFree ? 0 : parsePriceUsd(p.price?.discountedPrice || p.price?.basePrice);
        const discount = parseDiscountPct(p.price?.discountText);
        const platforms = Array.isArray(p.platforms) && p.platforms.length ? p.platforms : ['PS5'];
        const isPreorder = (p.skus ?? []).some(s => s.type === 'PREORDER');
        out.push({
          platform: 'ps',
          id: p.id,
          title: p.name,
          publisher: 'PlayStation Store',
          genre: p.localizedStoreDisplayClassification || 'Full Game',
          sub_platforms: platforms,
          cover,
          hero,
          released: null,
          price: salePrice,
          base_price: basePrice,
          discount_pct: discount,
          currency: 'USD',
          score: null,
          ratings: null,
          rank: idx + 1,
          chart: cat.chart,
          store_url: `https://store.playstation.com/en-us/product/${encodeURIComponent(p.id)}`,
          tags: [...platforms, isPreorder ? 'Pre-Order' : null, p.price?.isFree ? 'Free-to-Play' : null, discount > 0 ? `-${discount}%` : null].filter(Boolean),
          screenshots: media.filter(m => m.type === 'IMAGE' && m.url).slice(0, 4).map(m => m.url),
          description: `${p.name} trên ${platforms.join(' / ')} (${p.localizedStoreDisplayClassification || 'Full Game'}). Nguồn: PlayStation Store US (${cat.chart}).`,
        });
      });
    } catch {
      // try next category
    }
  }
  return out.slice(0, limit);
}

export default {
  id: 'ps',
  label: 'PlayStation (PS5/PS4)',
  order: 10,
  fetch: () => fetchPlayStationGames(36),
};
