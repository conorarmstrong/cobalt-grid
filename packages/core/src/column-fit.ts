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
  const free = new Set(items.map((_, i) => i));
  let room = target;
  for (let pass = 0; pass <= items.length && free.size > 0; pass++) {
    let base = 0;
    for (const i of free) base += Math.max(1, items[i].width);
    let clamped = false;
    for (const i of [...free]) {
      const want = (room * Math.max(1, items[i].width)) / base;
      if (want < items[i].min || want > items[i].max) {
        out[i] = want < items[i].min ? items[i].min : items[i].max;
        room -= out[i];
        base -= Math.max(1, items[i].width);
        free.delete(i);
        clamped = true;
        break;
      }
    }
    if (clamped) continue;
    let used = 0;
    const list = [...free];
    list.forEach((i, n) => {
      const w = n === list.length - 1 ? Math.round(room - used) : Math.floor((room * Math.max(1, items[i].width)) / base);
      out[i] = Math.max(items[i].min, Math.min(items[i].max, w));
      used += out[i];
    });
    break;
  }
  return out;
}
