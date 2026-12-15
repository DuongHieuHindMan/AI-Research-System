// Helpers shared by the Steam source and the live detail fallback (free APIs, no key).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parseOwnersMid(str) {
  if (!str) return 0;
  const nums = String(str).replace(/,/g, '').match(/\d+/g)?.map(Number) ?? [];
  if (nums.length >= 2) return Math.round((nums[0] + nums[1]) / 2);
  return nums[0] ?? 0;
}

export function reviewSummaryFromCounts(pos, neg) {
  const total = (pos || 0) + (neg || 0);
  if (!total) return { summary: 'No Reviews', tone: 'mixed' };
  const ratio = pos / total;
  if (ratio >= 0.95 && total >= 500) return { summary: 'Overwhelmingly Positive', tone: 'positive' };
  if (ratio >= 0.80 && total >= 50) return { summary: 'Very Positive', tone: 'positive' };
  if (ratio >= 0.70) return { summary: 'Mostly Positive', tone: 'positive' };
  if (ratio >= 0.40) return { summary: 'Mixed', tone: 'mixed' };
  return { summary: 'Mostly Negative', tone: 'negative' };
}

export async function fetchJsonSafe(url, timeoutMs = 15000) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function fetchSteamDetail(appid) {
  const d = await fetchJsonSafe(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appid)}`, 10000);
  if (!d?.name) return null;
  const tags = d.tags && typeof d.tags === 'object'
    ? Object.entries(d.tags).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k)
    : [];
  return { tags, genre: d.genre || '', languages: d.languages || '' };
}
