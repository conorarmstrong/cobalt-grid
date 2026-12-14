/**
 * Pure scale and geometry maths for the charts of the React grid and the element. No DOM, no React.
 * Every y domain includes zero, so bars, lines and areas share one baseline.
 */

export interface ChartDomain {
  min: number;
  max: number;
  ticks: number[];
}

export interface PlotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BarRect {
  series: number;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
}

export interface ChartPoint {
  x: number;
  y: number;
  value: number;
}

/** Replace NaN and infinities with 0 so they never reach the maths. */
export function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

/** Round a raw step up to 1, 2, 5 or 10 times a power of ten. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nice * pow;
}

/**
 * Build a domain that always contains zero and rounds out to tidy tick values.
 * All positive data gives min 0. All negative data gives max 0. Mixed data gives both sides.
 */
export function buildDomain(values: number[], targetTicks = 4): ChartDomain {
  let lo = 0;
  let hi = 0;
  for (const v of values) {
    const n = finite(v);
    if (n < lo) lo = n;
    if (n > hi) hi = n;
  }
  if (lo === 0 && hi === 0) hi = 1;
  const step = niceStep((hi - lo) / Math.max(1, targetTicks));
  const decimals = Math.min(100, Math.max(0, -Math.floor(Math.log10(step)) + 1));
  const round = (n: number) => Number(n.toFixed(decimals));
  const min = round(Math.floor(lo / step) * step);
  const max = round(Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  const count = Math.round((max - min) / step);
  for (let i = 0; i <= count; i++) ticks.push(round(min + i * step));
  return { min, max, ticks };
}

/** Map a value to a y pixel. The domain max sits at the top of the box. */
export function scaleY(value: number, domain: ChartDomain, box: PlotBox): number {
  const span = domain.max - domain.min || 1;
  return box.top + ((domain.max - finite(value)) / span) * box.height;
}

/** Pixel y of the zero baseline. */
export function baselineY(domain: ChartDomain, box: PlotBox): number {
  return scaleY(0, domain, box);
}

/**
 * Grouped bars. Positive bars rise from the baseline and negative bars hang below it.
 * `values[s][i]` is series s at category i.
 */
export function barRects(
  values: number[][],
  categories: number,
  domain: ChartDomain,
  box: PlotBox,
  fill = 0.7,
): BarRect[] {
  const seriesCount = values.length;
  if (seriesCount === 0 || categories === 0) return [];
  const step = box.width / categories;
  const groupW = step * fill;
  const barW = Math.max(2, groupW / seriesCount);
  const usedW = barW * seriesCount;
  const zeroY = baselineY(domain, box);
  const out: BarRect[] = [];
  for (let i = 0; i < categories; i++) {
    const start = box.left + i * step + (step - usedW) / 2;
    for (let s = 0; s < seriesCount; s++) {
      const value = finite(values[s][i] ?? 0);
      const y = scaleY(value, domain, box);
      out.push({
        series: s,
        index: i,
        x: start + s * barW,
        y: Math.min(y, zeroY),
        width: barW,
        height: Math.abs(zeroY - y),
        value,
      });
    }
  }
  return out;
}

/** Line and scatter points, spread evenly across the box width. */
export function linePoints(values: number[], domain: ChartDomain, box: PlotBox): ChartPoint[] {
  const n = values.length;
  return values.map((raw, i) => {
    const value = finite(raw);
    return {
      x: box.left + (n === 1 ? box.width / 2 : (i / (n - 1)) * box.width),
      y: scaleY(value, domain, box),
      value,
    };
  });
}

/** Closed area path between the line and the zero baseline. */
export function areaPath(points: ChartPoint[], zeroY: number): string {
  if (points.length === 0) return '';
  const f = (n: number) => n.toFixed(1);
  const first = points[0];
  const last = points[points.length - 1];
  return `M ${f(first.x)},${f(zeroY)} L ${points.map((p) => `${f(p.x)},${f(p.y)}`).join(' L ')} L ${f(last.x)},${f(zeroY)} Z`;
}

/** Pie slice shares. Negative values get no slice. */
export function pieShares(values: number[]): number[] {
  const clipped = values.map((v) => Math.max(0, finite(v)));
  const total = clipped.reduce((s, v) => s + v, 0);
  return clipped.map((v) => (total > 0 ? v / total : 0));
}

/** Highest and lowest stack heights, for the domain of a stacked bar chart. Includes zero. */
export function stackExtent(values: number[][], categories: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < categories; i++) {
    let pos = 0;
    let neg = 0;
    for (const s of values) {
      const v = finite(s[i] ?? 0);
      if (v >= 0) pos += v;
      else neg += v;
    }
    out.push(pos, neg);
  }
  return out;
}

/** Stacked bars. Positive values pile up from the baseline and negative ones down from it. */
export function stackedRects(
  values: number[][],
  categories: number,
  domain: ChartDomain,
  box: PlotBox,
  fill = 0.6,
): BarRect[] {
  if (values.length === 0 || categories === 0) return [];
  const step = box.width / categories;
  const barW = Math.max(2, step * fill);
  const out: BarRect[] = [];
  for (let i = 0; i < categories; i++) {
    let up = 0;
    let down = 0;
    values.forEach((s, series) => {
      const value = finite(s[i] ?? 0);
      const from = value >= 0 ? up : down;
      const to = from + value;
      if (value >= 0) up = to;
      else down = to;
      const y1 = scaleY(from, domain, box);
      const y2 = scaleY(to, domain, box);
      out.push({ series, index: i, x: box.left + i * step + (step - barW) / 2, y: Math.min(y1, y2), width: barW, height: Math.abs(y1 - y2), value });
    });
  }
  return out;
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
}

/**
 * Counts values into equal-width bins. Without `binCount` the count is the square root of the number of values,
 * between 3 and 20. The last bin includes its upper edge. Non-finite values are ignored.
 */
export function histogramBins(values: number[], binCount?: number): HistogramBin[] {
  const v = values.filter((n) => Number.isFinite(n));
  if (v.length === 0) return [];
  let lo = v[0];
  let hi = v[0];
  for (const n of v) {
    if (n < lo) lo = n;
    if (n > hi) hi = n;
  }
  if (lo === hi) return [{ from: lo, to: hi, count: v.length }];
  const n = Math.max(1, Math.min(50, Math.round(binCount ?? Math.max(3, Math.min(20, Math.ceil(Math.sqrt(v.length)))))));
  const width = (hi - lo) / n;
  const bins: HistogramBin[] = Array.from({ length: n }, (_, i) => ({ from: lo + i * width, to: i === n - 1 ? hi : lo + (i + 1) * width, count: 0 }));
  for (const x of v) bins[Math.min(n - 1, Math.floor((x - lo) / width))].count++;
  return bins;
}

export interface WaterfallBar {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
  /** The running total after this bar */
  total: number;
  /** True for the closing bar that shows the total */
  isTotal: boolean;
}

/** The values a waterfall draws: the running totals, and the final total. Used for the domain. */
export function waterfallExtent(values: number[]): number[] {
  const out: number[] = [0];
  let run = 0;
  for (const raw of values) {
    run += finite(raw);
    out.push(run);
  }
  return out;
}

/** A waterfall: each value floats from the running total to the next one. A last bar shows the total from zero. */
export function waterfallBars(values: number[], domain: ChartDomain, box: PlotBox, fill = 0.6): WaterfallBar[] {
  if (values.length === 0) return [];
  const count = values.length + 1;
  const step = box.width / count;
  const barW = Math.max(2, step * fill);
  const out: WaterfallBar[] = [];
  let run = 0;
  for (let i = 0; i < count; i++) {
    const isTotal = i === values.length;
    const from = isTotal ? 0 : run;
    const value = isTotal ? run : finite(values[i]);
    const to = isTotal ? run : run + value;
    if (!isTotal) run = to;
    const y1 = scaleY(from, domain, box);
    const y2 = scaleY(to, domain, box);
    out.push({ index: i, x: box.left + i * step + (step - barW) / 2, y: Math.min(y1, y2), width: barW, height: Math.abs(y1 - y2), value, total: run, isTotal });
  }
  return out;
}

export interface TreemapCell {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
}

/**
 * Squarified tree map. Cells have an area in proportion to their value, biggest first. Zero and negative values
 * get no cell. The cells tile the box.
 */
export function treemapCells(values: number[], box: PlotBox): TreemapCell[] {
  const items = values
    .map((v, index) => ({ index, value: Math.max(0, finite(v)) }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = items.reduce((s, d) => s + d.value, 0);
  if (total <= 0) return [];
  const scale = (box.width * box.height) / total;
  const out: TreemapCell[] = [];
  let x = box.left;
  let y = box.top;
  let w = box.width;
  let h = box.height;
  let i = 0;
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((s, a) => s + a, 0);
    const max = Math.max(...row);
    const min = Math.min(...row);
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  while (i < items.length) {
    const side = Math.min(w, h);
    const row = [items[i]];
    let j = i + 1;
    while (j < items.length) {
      const areas = row.map((d) => d.value * scale);
      if (worst([...areas, items[j].value * scale], side) <= worst(areas, side)) row.push(items[j++]);
      else break;
    }
    const sum = row.reduce((s, d) => s + d.value * scale, 0);
    const last = j >= items.length;
    if (w >= h) {
      const rw = last ? w : sum / h;
      let cy = y;
      row.forEach((d, k) => {
        const ch = k === row.length - 1 ? y + h - cy : (d.value * scale) / rw;
        out.push({ index: d.index, x, y: cy, width: rw, height: ch, value: d.value });
        cy += ch;
      });
      x += rw;
      w -= rw;
    } else {
      const rh = last ? h : sum / w;
      let cx = x;
      row.forEach((d, k) => {
        const cw = k === row.length - 1 ? x + w - cx : (d.value * scale) / rh;
        out.push({ index: d.index, x: cx, y, width: cw, height: rh, value: d.value });
        cx += cw;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}

/** The point of a radar axis: `fraction` (0 to 1) of the way from the centre, axis `i` of `n`, starting at the top. */
export function radarPoint(i: number, n: number, fraction: number, cx: number, cy: number, r: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
  return { x: cx + Math.cos(angle) * r * fraction, y: cy + Math.sin(angle) * r * fraction };
}

/** A bubble radius from its value: area grows with the value, from `minR` to `maxR`. */
export function bubbleRadius(value: number, max: number, minR = 4, maxR = 22): number {
  if (!(max > 0)) return minR;
  return minR + Math.sqrt(Math.max(0, finite(value)) / max) * (maxR - minR);
}

export type TimeUnit = 'hour' | 'day' | 'month' | 'year';

export interface TimeTick {
  time: number;
  unit: TimeUnit;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Steps in order, from fine to coarse: [unit, amount of that unit]
const TIME_STEPS: Array<[TimeUnit, number]> = [
  ['hour', 1], ['hour', 3], ['hour', 6], ['hour', 12],
  ['day', 1], ['day', 2], ['day', 7], ['day', 14],
  ['month', 1], ['month', 3], ['month', 6],
  ['year', 1], ['year', 2], ['year', 5], ['year', 10], ['year', 25], ['year', 50], ['year', 100],
];

function stepMs(unit: TimeUnit, n: number): number {
  return unit === 'hour' ? n * HOUR : unit === 'day' ? n * DAY : unit === 'month' ? n * 30.44 * DAY : n * 365.25 * DAY;
}

/**
 * Ticks for a time axis, in UTC, on round dates: whole hours, days (weeks start on a Monday), months or years.
 * Picks the finest step that gives at most `maxTicks` ticks. Times are milliseconds since the epoch.
 */
export function timeTicks(min: number, max: number, maxTicks = 6): TimeTick[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) return [];
  const span = max - min;
  let pick = TIME_STEPS[TIME_STEPS.length - 1];
  for (const s of TIME_STEPS) {
    if (span / stepMs(s[0], s[1]) <= maxTicks - 1) {
      pick = s;
      break;
    }
  }
  const [unit, n] = pick;
  const out: TimeTick[] = [];
  if (unit === 'hour' || unit === 'day') {
    const size = stepMs(unit, n);
    // Weekly steps start on a Monday: 5 Jan 1970, four days after the epoch, is the first one
    const origin = n === 7 || n === 14 ? 4 * DAY : 0;
    for (let t = Math.ceil((min - origin) / size) * size + origin; t <= max; t += size) out.push({ time: t, unit });
    return out;
  }
  const d = new Date(min);
  let year = d.getUTCFullYear();
  let month = unit === 'year' ? 0 : d.getUTCMonth();
  if (unit === 'year') year = Math.floor(year / n) * n;
  else month = Math.floor(month / n) * n;
  for (let guard = 0; guard < 1000; guard++) {
    const t = Date.UTC(year, month, 1);
    if (t > max) break;
    if (t >= min) out.push({ time: t, unit });
    if (unit === 'year') year += n;
    else {
      month += n;
      year += Math.floor(month / 12);
      month %= 12;
    }
  }
  return out;
}
