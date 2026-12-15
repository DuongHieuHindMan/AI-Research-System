// Free official Console store feeds:
// 1. PlayStation Store (PS5/PS4) via official web.np.playstation.com GraphQL API
// 2. Xbox (Series X|S / One) via official catalog.gamepass.com SIGL + displaycatalog.mp.microsoft.com API
// 3. Nintendo Switch via official searching.nintendo-europe.com Solr API
// 100% free, zero API key needed.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function parsePriceUsd(str) {
  if (!str) return 0;
  if (/free/i.test(str)) return 0;
  const m = String(str).replace(/,/g, '').match(/[\d.]+/);
  return m ? Number(m[0]) : 0;
}

function parseDiscountPct(str) {
  if (!str) return 0;
  const m = String(str).match(/(\d+)\s*%/);
  return m ? Number(m[1]) : 0;
}

function toIsoDay(str) {
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-CA');
}

// 1. PlayStation Store (PS5 & PS4)
async function fetchPlayStationGames(limit = 36) {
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

// 2. Xbox (Series X|S / One) via official Microsoft SIGL + DisplayCatalog
async function fetchXboxGames(limit = 36) {
  // Most Popular / Top Console Games SIGL
  const siglUrls = [
    { chart: 'Xbox Most Popular', url: 'https://catalog.gamepass.com/sigls/v2?id=f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e&language=en-us&market=US' },
  ];
  const ids = [];
  const seen = new Set();
  for (const s of siglUrls) {
    const r = await fetch(s.url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) continue;
    const arr = await r.json();
    for (const item of arr) {
      if (item?.id && !seen.has(item.id) && ids.length < limit) {
        seen.add(item.id);
        ids.push(item.id);
      }
    }
  }
  if (!ids.length) return [];

  const out = [];
  // Fetch in batches of 20 from DisplayCatalog
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    const url = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${encodeURIComponent(chunk.join(','))}&market=US&languages=en-us`;
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) continue;
    const j = await r.json();
    for (const p of j?.Products ?? []) {
      const lp = p?.LocalizedProperties?.[0];
      const mp = p?.MarketProperties?.[0];
      if (!lp?.ProductTitle) continue;
      const imgs = lp.Images ?? [];
      const fixUri = u => (u ? (u.startsWith('//') ? `https:${u}` : u) : '');
      const cover = fixUri(imgs.find(x => x.ImagePurpose === 'BoxArt' || x.ImagePurpose === 'Poster' || x.ImagePurpose === 'FeaturePromotionalSquareArt')?.Uri || imgs[0]?.Uri);
      const hero = fixUri(imgs.find(x => x.ImagePurpose === 'SuperHeroArt' || x.ImagePurpose === 'BrandedKeyArt')?.Uri || cover);
      const screenshots = imgs.filter(x => x.ImagePurpose === 'Screenshot').slice(0, 4).map(x => fixUri(x.Uri));
      const priceObj = p?.DisplaySkuAvailabilities?.[0]?.Availabilities?.[0]?.OrderManagementData?.Price;
      const listPrice = Number(priceObj?.ListPrice ?? 0);
      const msrp = Number(priceObj?.MSRP ?? listPrice);
      const discount = msrp > listPrice && msrp > 0 ? Math.round(((msrp - listPrice) / msrp) * 100) : 0;
      const usage = (mp?.UsageData ?? []).find(u => u.AggregateTimeSpan === 'AllTime') || mp?.UsageData?.[0];
      const score = usage?.AverageRating ? Math.round(usage.AverageRating * 10) / 10 : null;
      const ratings = usage?.RatingCount ?? null;
      const cat = p?.Properties?.Category || 'Action & adventure';
      const rank = ids.indexOf(p.ProductId) + 1;
      out.push({
        platform: 'xbox',
        id: p.ProductId,
        title: lp.ProductTitle,
        publisher: lp.PublisherName || lp.DeveloperName || 'Xbox',
        genre: cat,
        sub_platforms: ['Xbox Series X|S', 'Xbox One'],
        cover,
        hero,
        released: toIsoDay(mp?.OriginalReleaseDate),
        price: listPrice,
        base_price: msrp,
        discount_pct: discount,
        currency: 'USD',
        score,
        ratings,
        rank: rank || out.length + 1,
        chart: 'Xbox Game Pass & Store',
        store_url: `https://www.xbox.com/en-US/games/store/-/${encodeURIComponent(p.ProductId)}`,
        tags: [cat, 'Game Pass', discount > 0 ? `-${discount}%` : null].filter(Boolean),
        screenshots: screenshots.length ? screenshots : (hero ? [hero] : []),
        description: String(lp.ShortDescription || lp.ProductDescription || '').slice(0, 800),
      });
    }
  }
  return out;
}

// 3. Nintendo Switch via official Nintendo Europe Solr Search API
async function fetchNintendoSwitchGames(limit = 40) {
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

/**
 * Fetches Console games from PlayStation, Xbox, and Nintendo Switch in parallel.
 */
export async function fetchAllConsoleGames() {
  const games = [];
  const report = [];

  const jobs = [
    { key: 'ps', label: 'PlayStation (PS5/PS4)', fn: () => fetchPlayStationGames(36) },
    { key: 'xbox', label: 'Xbox Store & Game Pass', fn: () => fetchXboxGames(36) },
    { key: 'nintendo', label: 'Nintendo Switch eShop', fn: () => fetchNintendoSwitchGames(40) },
  ];

  await Promise.all(jobs.map(async j => {
    try {
      const list = await j.fn();
      games.push(...list);
      report.push({ platform: j.label, count: list.length, error: null });
    } catch (err) {
      report.push({ platform: j.label, count: 0, error: err.message });
    }
  }));

  return { games, report };
}

