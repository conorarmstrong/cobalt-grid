/** One column that can take part in fitting to a width. */
export interface FitItem {
  width: number;
  min: number;
  max: number;
}

/**
 * Whole-pixel widths for `items` that add up to `target`, each kept between its `min` and `max`.
 * Widths scale in proportion to where they start. A column that hits a limit keeps it and the
 * rest share what is left. When the limits make `target` impossible, the closest the limits allow.
 */
export function fitWidths(items: FitItem[], target: number): number[] {
  const out = items.map((i) => Math.max(i.min, Math.min(i.max, i.width)));
  const share = items.map((i) => Math.max(1, i.width));
  const free = new Set(items.map((_, i) => i));
  let room = target;
  while (free.size > 0) {
    let base = 0;
    for (const i of free) base += share[i];
    const want = (i: number) => (room * share[i]) / base;
    // Limits met from both sides pull against each other, so only the side that wins is settled in one pass
    let excess = 0;
    for (const i of free) excess += Math.max(items[i].min, Math.min(items[i].max, want(i))) - want(i);
    const stuck = [...free].filter((i) => (excess >= 0 && want(i) < items[i].min) || (excess <= 0 && want(i) > items[i].max));
    if (stuck.length === 0) {
      let used = 0;
      const list = [...free];
      list.forEach((i, n) => {
        const w = n === list.length - 1 ? Math.round(room - used) : Math.floor(want(i));
        out[i] = Math.max(items[i].min, Math.min(items[i].max, w));
        used += out[i];
      });
      break;
    }
    for (const i of stuck) out[i] = want(i) < items[i].min ? items[i].min : items[i].max;
    for (const i of stuck) {
      room -= out[i];
      free.delete(i);
    }
  }
  return out;
}
