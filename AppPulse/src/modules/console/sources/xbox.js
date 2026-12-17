// Xbox Game Pass console catalog (catalog.gamepass.com SIGL "All Console Games"), details from displaycatalog. Any chunk that
// fails fails the whole source (save() then keeps the previous rows) instead of storing a truncated catalog.
// Not covered: the full Xbox store (18269 products on 2026-12-15 via emerald.xboxservices.com/xboxcomfd/browse); its continuation
// token carries every previous product id, so the 731 pages of 25 must run one after another and grow each time.
import { UA, getJson, mapPool, MAX_ITEMS, toIsoDay } from '../util.js';

const CHUNK = 20; // product ids per displaycatalog call (the size the site itself uses)
const CONCURRENCY = 4; // chunks in flight at once
const PAUSE_MS = 0; // wait after each chunk of a worker; raise if the catalog starts answering 429
const SIGL = 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e'; // 628 ids on 2026-12-15 (the Game Pass "All Console Games" list, in the site's order)
const CHART = 'Xbox Game Pass Console Catalog';

const fixUri = u => (u ? (u.startsWith('//') ? `https:${u}` : u) : '');

/** One displaycatalog product -> console_games row, or null without a title. */
export function toGame(p, rank) {
  const lp = p?.LocalizedProperties?.[0];
  const mp = p?.MarketProperties?.[0];
  if (!lp?.ProductTitle) return null;
  const imgs = lp.Images ?? [];
  const cover = fixUri(imgs.find(x => x.ImagePurpose === 'BoxArt' || x.ImagePurpose === 'Poster' || x.ImagePurpose === 'FeaturePromotionalSquareArt')?.Uri || imgs[0]?.Uri);
  const hero = fixUri(imgs.find(x => x.ImagePurpose === 'SuperHeroArt' || x.ImagePurpose === 'BrandedKeyArt')?.Uri || cover);
  const screenshots = imgs.filter(x => x.ImagePurpose === 'Screenshot').slice(0, 4).map(x => fixUri(x.Uri));
  const priceObj = p?.DisplaySkuAvailabilities?.[0]?.Availabilities?.[0]?.OrderManagementData?.Price;
  const listPrice = Number(priceObj?.ListPrice ?? 0);
  const msrp = Number(priceObj?.MSRP ?? listPrice);
  const discount = msrp > listPrice && msrp > 0 ? Math.round(((msrp - listPrice) / msrp) * 100) : 0;
  const usage = (mp?.UsageData ?? []).find(u => u.AggregateTimeSpan === 'AllTime') || mp?.UsageData?.[0];
  const score = usage?.AverageRating ? Math.round(usage.AverageRating * 10) / 10 : null;
  const cat = p?.Properties?.Category || 'Action & adventure';
  return {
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
    ratings: usage?.RatingCount ?? null,
    rank,
    chart: CHART,
    store_url: `https://www.xbox.com/en-US/games/store/-/${encodeURIComponent(p.ProductId)}`,
    tags: [cat, 'Game Pass', discount > 0 ? `-${discount}%` : null].filter(Boolean),
    screenshots: screenshots.length ? screenshots : (hero ? [hero] : []),
    description: String(lp.ShortDescription || lp.ProductDescription || '').slice(0, 800),
  };
}

async function fetchXboxGames() {
  const list = await getJson(`https://catalog.gamepass.com/sigls/v2?id=${SIGL}&language=en-us&market=US`);
  if (!Array.isArray(list)) throw new Error('Xbox SIGL: câu trả lời đổi cấu trúc (không phải mảng)');
  const ids = [...new Set(list.map(i => i?.id).filter(Boolean))].slice(0, MAX_ITEMS);
  if (!ids.length) throw new Error('Xbox SIGL: danh sách rỗng');
  const rank = new Map(ids.map((id, i) => [id, i + 1]));
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const pages = await mapPool(chunks, CONCURRENCY, async chunk => {
    const url = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${encodeURIComponent(chunk.join(','))}&market=US&languages=en-us`;
    return (await getJson(url, { headers: { 'user-agent': UA } }))?.Products ?? [];
  }, PAUSE_MS);
  return pages.flat().map(p => toGame(p, rank.get(p?.ProductId) ?? 999)).filter(Boolean);
}

export default {
  id: 'xbox',
  label: 'Xbox Store & Game Pass',
  order: 20,
  timeoutMs: 300000, // 32 chunks at 4 in flight: seconds measured; room for retries
  fetch: () => fetchXboxGames(),
};
