/**
 * Pure scale and geometry maths for IntegratedChart. No DOM, no React.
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
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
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
