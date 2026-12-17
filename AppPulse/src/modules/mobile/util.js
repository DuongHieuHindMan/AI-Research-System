// Helpers shared by the mobile sync and its estimate providers.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const STORES = ['gp', 'ios'];

/** Key of one store listing: also the game_id of its rows in game_metrics. */
export const appKey = a => `${a.store}:${a.id}`;

export const today = () => new Date().toLocaleDateString('en-CA');

export async function runPool(items, concurrency, fn) {
  let idx = 0;
  const results = [];
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
