// Helpers shared by the Console sources only.

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parsePriceUsd(str) {
  if (!str) return 0;
  if (/free/i.test(str)) return 0;
  const m = String(str).replace(/,/g, '').match(/[\d.]+/);
  return m ? Number(m[0]) : 0;
}

export function parseDiscountPct(str) {
  if (!str) return 0;
  const m = String(str).match(/(\d+)\s*%/);
  return m ? Number(m[1]) : 0;
}

export function toIsoDay(str) {
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-CA');
}
