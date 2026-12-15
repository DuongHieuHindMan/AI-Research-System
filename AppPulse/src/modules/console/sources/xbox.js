import { UA, toIsoDay } from '../util.js';

async function fetchXboxGames(limit) {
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

export default {
  id: 'xbox',
  label: 'Xbox Store & Game Pass',
  order: 20,
  fetch: () => fetchXboxGames(36),
};
