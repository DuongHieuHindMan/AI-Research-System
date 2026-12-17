// What a source for the shared tables returns: items by id (a later call adds fields, a missing one never blanks an
// earlier one) + metric rows. Platform-agnostic; any module's sources may use it.
export function collector() {
  const items = new Map(), metrics = [];
  const add = (id, metric, value, kind = 'exact') => { if (value != null && Number.isFinite(Number(value))) metrics.push({ game_id: id, metric, value: Number(value), kind }); };
  return {
    add,
    item: it => items.set(it.id, { ...items.get(it.id), ...Object.fromEntries(Object.entries(it).filter(([, v]) => v != null)) }),
    band: (id, metric, range) => { if (range) { add(id, `${metric}_min`, range[0], 'band'); add(id, `${metric}_max`, range[1], 'band'); } },
    done: () => ({ items: [...items.values()], metrics }),
  };
}
