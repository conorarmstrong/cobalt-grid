/**
 * The width a column needs for its cells. With `ignoreOutliers`, a cell wider than the upper fence
 * of the usual rule (the third quartile plus 1.5 times the spread between the quartiles) does not
 * count. Fewer than four cells are all kept. Zero when there are none.
 */
export function widestCell(widths: ReadonlyArray<number>, ignoreOutliers: boolean): number {
  if (widths.length === 0) return 0;
  let max = 0;
  for (const w of widths) if (w > max) max = w;
  if (!ignoreOutliers || widths.length < 4) return max;
  const sorted = [...widths].sort((a, b) => a - b);
  const at = (p: number) => {
    const pos = (sorted.length - 1) * p;
    const lo = Math.floor(pos);
    return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
  };
  const q1 = at(0.25);
  const q3 = at(0.75);
  const fence = q3 + 1.5 * (q3 - q1);
  let kept = 0;
  for (const w of sorted) if (w <= fence && w > kept) kept = w;
  return kept;
}
