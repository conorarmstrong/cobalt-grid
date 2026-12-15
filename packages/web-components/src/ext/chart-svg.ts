import {
  areaPath, barRects, baselineY, bubbleRadius, buildDomain, histogramBins, linePoints, pieShares, radarPoint, scaleY, stackedRects, stackExtent,
  timeTicks, treemapCells, waterfallBars, waterfallExtent,
  type ChartDatum, type ChartDomain, type ChartSeries, type ChartType, type PlotBox,
} from '@cobalt-grid/core/internal/charts';

// The SVG of a chart, drawn with DOM calls. It is the drawing of the React grid's IntegratedChart, on the same maths from core, without a
// framework. It makes a whole new svg for the given data: the part draws again when the data, the type or the selected point changes.

export interface ChartSvgOptions {
  data: ChartDatum[];
  series?: ChartSeries[];
  type: ChartType;
  title: string;
  locale?: string;
  formatValue?: (value: number, series: number, index?: number) => string;
  height?: number;
  fontSize?: number;
  timeAxis?: boolean;
  bins?: number;
  /** The point drawn as chosen. The others fade. */
  selectedIndex?: number | null;
  /** Makes the points buttons: a click, Enter or Space picks one */
  onPointClick?: (index: number, datum: ChartDatum) => void;
  /** Called with the text of the point under the pointer, or null */
  onHover?: (text: string | null) => void;
  /** The words of the chart: `chartNoData`, `chartLabel` and the rest, by key */
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const NS = 'http://www.w3.org/2000/svg';
const MAX_POINTS = 24;
const MAX_TIME_POINTS = 200;
const MAX_HISTOGRAM_VALUES = 5000;
const MAX_SERIES = 8;
const seriesColor = (s: number): string => `var(--cg-chart-${(s % 8) + 1})`;
export const CHART_TYPES: ChartType[] = ['bar', 'line', 'area', 'pie', 'scatter', 'stacked', 'donut', 'histogram', 'bubble', 'radar', 'waterfall', 'treemap'];
export const CHART_TYPE_KEYS: Record<ChartType, string> = {
  bar: 'chartTypeBar', line: 'chartTypeLine', area: 'chartTypeArea', pie: 'chartTypePie', scatter: 'chartTypeScatter', stacked: 'chartTypeStacked',
  donut: 'chartTypeDonut', histogram: 'chartTypeHistogram', bubble: 'chartTypeBubble', radar: 'chartTypeRadar', waterfall: 'chartTypeWaterfall', treemap: 'chartTypeTreemap',
};
const TIME_FORMAT: Record<'hour' | 'day' | 'month' | 'year', Intl.DateTimeFormatOptions> = {
  hour: { month: 'short', day: 'numeric', hour: 'numeric' },
  day: { month: 'short', day: 'numeric' },
  month: { month: 'short', year: '2-digit' },
  year: { year: 'numeric' },
};

type Attrs = Record<string, string | number | undefined>;
function node<K extends keyof SVGElementTagNameMap>(name: K, attrs: Attrs = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The chart as an svg. Reads nothing from the page, so a test can draw it on its own. */
export function drawChartSvg(o: ChartSvgOptions): SVGSVGElement {
  const { type, t } = o;
  const data = o.data;
  const plain = (n: number): string => n.toLocaleString(o.locale);
  const fmt = (n: number, s = 0, i?: number): string => (o.formatValue ? o.formatValue(n, s, i) : plain(n));
  const histogram = type === 'histogram';
  const useTime = o.timeAxis === true && (type === 'bar' || type === 'line' || type === 'area' || type === 'scatter') && data.length > 0 && data.every((d) => Number.isFinite(d.x));
  const isPie = type === 'pie' || type === 'donut';
  const typeName = t(CHART_TYPE_KEYS[type]);

  // The points the chart plots. A histogram plots its bins, and a time axis plots in date order.
  let sliced: ChartDatum[];
  let given: ChartSeries[] | undefined;
  if (histogram) {
    const source = o.series && o.series.length > 0 ? o.series[0].values : data.map((d) => d.value);
    const binned = histogramBins(source.slice(0, MAX_HISTOGRAM_VALUES), o.bins);
    const edge = (n: number): string => (o.formatValue ? o.formatValue(n, 0) : n.toLocaleString(o.locale));
    sliced = binned.map((b) => ({ label: t('chartBinRange', { from: edge(b.from), to: edge(b.to) }), value: b.count }));
    given = [{ name: t('chartHistogramCount'), values: binned.map((b) => b.count) }];
  } else {
    let order = data.map((_, i) => i);
    if (useTime) order = order.sort((a, b) => (data[a].x as number) - (data[b].x as number));
    order = order.slice(0, useTime ? MAX_TIME_POINTS : MAX_POINTS);
    sliced = order.map((i) => data[i]);
    given = o.series && o.series.length > 0 ? o.series.slice(0, MAX_SERIES).map((s) => ({ name: s.name, values: order.map((i) => s.values[i] ?? 0) })) : undefined;
  }
  const allSeries: ChartSeries[] = given && given.length > 0 ? given : [{ name: t('chartSeriesValue'), values: sliced.map((d) => d.value) }];
  const multi = allSeries.length > 1;
  const values = allSeries.map((s) => sliced.map((_, i) => s.values[i] ?? 0));
  const bubble = type === 'bubble';
  const bubbleX = bubble ? (multi ? values[0] : sliced.map((d, i) => d.x ?? i)) : [];
  const bubbleY = bubble ? (multi ? values[1] : values[0]) : [];
  const bubbleSize = bubble ? (allSeries.length > 2 ? values[2] : sliced.map((d) => d.size ?? 0)) : [];
  const fs = o.fontSize ?? 10;
  const waterfall = type === 'waterfall';
  const domain: ChartDomain = buildDomain(type === 'stacked' ? stackExtent(values, sliced.length) : waterfall ? waterfallExtent(values[0]) : bubble ? bubbleY : values.flat());
  const svgW = 680;
  const svgH = o.height ?? 220;
  const padL = 48;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const chartW = svgW - padL - padR;
  const chartH = svgH - padT - padB;
  const box: PlotBox = { left: padL, top: padT, width: chartW, height: chartH };
  const zeroY = baselineY(domain, box);
  const axes = !isPie && type !== 'radar' && type !== 'treemap';
  const shownValue = (s: number, i: number): string => (histogram ? plain(values[s][i]) : fmt(values[s][i], s, i));

  const svg = node('svg', {
    role: o.onPointClick ? 'group' : 'img',
    width: '100%',
    height: svgH,
    viewBox: `0 0 ${svgW} ${svgH}`,
    'font-family': 'var(--cg-chart-font-family)',
    style: 'display:block;overflow:visible',
  });
  const label = t('chartLabel', { title: o.title, type: typeName });
  svg.setAttribute('aria-label', label);
  svg.append(node('title', {}, label));
  let summary = `${o.title}. ${t('chartNoData')}.`;
  if (sliced.length > 0) {
    const shown = isPie || type === 'treemap' || waterfall ? 1 : allSeries.length;
    const parts: string[] = [];
    for (let s = 0; s < shown; s++) parts.push(`${allSeries[s].name}: ${sliced.map((d, i) => `${d.label} ${shownValue(s, i)}`).join(', ')}`);
    summary = t('chartSummary', { title: o.title, type: typeName, series: shown, points: sliced.length, details: parts.join('. ') });
  }
  svg.append(node('desc', {}, summary));

  // Hover, click and keyboard behaviour for the shape that stands for point `i`. The points of one index fade together.
  const shapes = new Map<number, SVGElement[]>();
  let hovered: number | null = null;
  const dim = (i: number): boolean => (hovered !== null && hovered !== i) || (o.selectedIndex !== null && o.selectedIndex !== undefined && o.selectedIndex !== i);
  const baseOpacity = new Map<SVGElement, number>();
  const refade = (): void => {
    for (const [i, list] of shapes) for (const e of list) e.setAttribute('opacity', String(dim(i) ? 0.45 : (baseOpacity.get(e) ?? 0.92)));
  };
  const point = <E extends SVGElement>(e: E, i: number, full = 0.92): E => {
    const list = shapes.get(i) ?? [];
    list.push(e);
    shapes.set(i, list);
    baseOpacity.set(e, full);
    e.dataset.i = String(i);
    e.setAttribute('opacity', String(dim(i) ? 0.45 : full));
    e.addEventListener('mouseenter', () => {
      hovered = i;
      refade();
      o.onHover?.(`${sliced[i].label}: ${multi && !isPie && !histogram ? allSeries.map((s, si) => `${s.name} ${fmt(values[si][i], si, i)}`).join(', ') : shownValue(0, i)}`);
    });
    e.addEventListener('mouseleave', () => {
      hovered = null;
      refade();
      o.onHover?.(null);
    });
    if (o.onPointClick) {
      const pick = (): void => o.onPointClick?.(i, sliced[i]);
      e.setAttribute('role', 'button');
      e.setAttribute('tabindex', '0');
      e.setAttribute('aria-label', `${sliced[i].label}: ${shownValue(0, i)}`);
      e.setAttribute('aria-pressed', String(o.selectedIndex === i));
      e.style.cursor = 'pointer';
      e.addEventListener('click', pick);
      e.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Enter' || (ev as KeyboardEvent).key === ' ') {
          ev.preventDefault();
          pick();
        }
      });
    }
    return e;
  };
  const text = (s: string, x: number, y: number, extra: Attrs = {}): SVGTextElement =>
    node('text', { x, y, 'font-size': fs, fill: 'var(--cg-chart-muted)', style: 'font-family:var(--cg-chart-font-family)', ...extra }, s);
  const xLabel = (s: string, x: number): SVGTextElement => text(s, x, padT + chartH + 16, { 'text-anchor': 'middle' });

  // Where a point sits along x when the axis is a time axis
  const times = useTime ? sliced.map((d) => d.x as number) : [];
  const tMin = times.length ? Math.min(...times) : 0;
  const tMax = times.length ? Math.max(...times) : 0;
  const gaps = times.slice(1).map((v, i) => v - times[i]).filter((g) => g > 0);
  const minGap = gaps.length ? Math.min(...gaps) : 0;
  const half = type === 'bar' ? (minGap || 1) / 2 : 0;
  const timeSpan = tMax - tMin + half * 2 || 1;
  const timeX = (v: number): number => padL + ((v - tMin + half) / timeSpan) * chartW;
  const timeLabel = (tick: { time: number; unit: 'hour' | 'day' | 'month' | 'year' }): string => {
    try {
      return new Intl.DateTimeFormat(o.locale, { ...TIME_FORMAT[tick.unit], timeZone: 'UTC' }).format(tick.time);
    } catch {
      return new Date(tick.time).toISOString().slice(0, 10);
    }
  };
  const timeLabels = (): SVGElement[] => timeTicks(tMin - half, tMax + half, 6).map((tick) => xLabel(timeLabel(tick), timeX(tick.time)));

  if (axes && sliced.length > 0) {
    const g = node('g');
    for (const tick of domain.ticks) {
      const y = scaleY(tick, domain, box);
      g.append(node('line', { x1: padL, y1: y, x2: svgW - padR, y2: y, stroke: 'var(--cg-chart-grid)', 'stroke-dasharray': '3 3' }), text(histogram ? plain(tick) : fmt(tick, 0), padL - 6, y + 4, { 'text-anchor': 'end' }));
    }
    g.append(node('line', { class: 'cg-chart-zero', x1: padL, y1: zeroY, x2: svgW - padR, y2: zeroY, stroke: 'var(--cg-chart-axis)', 'stroke-width': 1.2 }));
    svg.append(g);
  }

  const g = node('g');
  svg.append(g);
  if (sliced.length === 0) {
    g.append(node('text', { x: svgW / 2, y: svgH / 2, 'text-anchor': 'middle', fill: 'var(--cg-chart-muted)' }, t('chartNoData')));
    return svg;
  }

  if (isPie) {
    const shares = pieShares(values[0]);
    const cx = svgW * 0.34;
    const cy = svgH / 2;
    const r = Math.min(cx - 20, svgH / 2 - 14);
    let angle = -Math.PI / 2;
    sliced.forEach((_, i) => {
      const share = shares[i];
      const next = angle + share * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(next);
      const y2 = cy + r * Math.sin(next);
      angle = next;
      // A lone slice has identical start and end points, which SVG does not draw as an arc
      const shape = share >= 1 ? node('circle', { cx, cy, r, fill: seriesColor(i) }) : node('path', { d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`, fill: seriesColor(i) });
      g.append(point(shape, i));
    });
    g.append(node('circle', { cx, cy, r: r * (type === 'donut' ? 0.62 : 0.46), fill: 'var(--cg-chart-bg)', 'pointer-events': 'none' }));
    sliced.slice(0, 8).forEach((d, i) => {
      const row = node('g', { transform: `translate(${svgW * 0.62}, ${20 + i * 22})` });
      row.append(node('rect', { width: 10, height: 10, rx: 2, fill: seriesColor(i) }), node('text', { x: 16, y: 9, 'font-size': fs + 1, fill: 'var(--cg-chart-text)' }, `${d.label.slice(0, 16)}: ${fmt(values[0][i], 0, i)}`));
      g.append(row);
    });
    return svg;
  }

  if (type === 'treemap') {
    for (const c of treemapCells(values[0], { left: 2, top: 2, width: svgW - 4, height: svgH - 4 })) {
      const cell = point(node('g'), c.index, 1);
      cell.append(node('rect', { x: c.x, y: c.y, width: Math.max(0, c.width - 2), height: Math.max(0, c.height - 2), rx: 3, fill: seriesColor(c.index) }));
      if (c.width > 54 && c.height > 30) {
        const label = node('text', { x: c.x + 6, y: c.y + 6 + fs, 'font-size': fs + 1, fill: 'var(--cg-accent-contrast)', 'pointer-events': 'none' }, sliced[c.index].label.slice(0, Math.max(4, Math.floor(c.width / 7))));
        label.append(node('tspan', { x: c.x + 6, dy: fs + 3 }, fmt(c.value, 0, c.index)));
        cell.append(label);
      }
      g.append(cell);
    }
    return svg;
  }

  if (type === 'radar') {
    const cx = svgW / 2;
    const cy = svgH / 2 + 4;
    const r = svgH / 2 - 26;
    const n = sliced.length;
    const max = Math.max(...values.flat().map((v) => Math.max(0, v)), 0) || 1;
    const poly = (list: Array<{ x: number; y: number }>): string => list.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    for (const f of [0.25, 0.5, 0.75, 1]) g.append(node('polygon', { points: poly(sliced.map((_, i) => radarPoint(i, n, f, cx, cy, r))), fill: 'none', stroke: 'var(--cg-chart-grid)', 'stroke-dasharray': '3 3' }));
    sliced.forEach((d, i) => {
      const end = radarPoint(i, n, 1, cx, cy, r);
      const lab = radarPoint(i, n, 1.12, cx, cy, r);
      g.append(node('line', { x1: cx, y1: cy, x2: end.x, y2: end.y, stroke: 'var(--cg-chart-grid)' }), text(d.label.slice(0, 10), lab.x, lab.y + 3, { 'text-anchor': Math.abs(lab.x - cx) < 6 ? 'middle' : lab.x > cx ? 'start' : 'end' }));
    });
    values.forEach((vals, si) => {
      const pts = vals.map((v, i) => radarPoint(i, n, Math.max(0, v) / max, cx, cy, r));
      g.append(node('polygon', { points: poly(pts), fill: seriesColor(si), 'fill-opacity': 0.18, stroke: seriesColor(si), 'stroke-width': 2 }));
      pts.forEach((p, i) => g.append(point(node('circle', { cx: p.x, cy: p.y, r: 3.2, fill: seriesColor(si) }), i, 1)));
    });
    return svg;
  }

  if (waterfall) {
    const bars = waterfallBars(values[0], domain, box);
    const step = chartW / bars.length;
    for (const b of bars) g.append(xLabel((b.isTotal ? t('chartWaterfallTotal') : sliced[b.index].label).slice(0, 8), padL + b.index * step + step / 2));
    for (const b of bars) {
      const rect = node('rect', { x: b.x, y: b.y, width: b.width, height: b.height, rx: 3, fill: b.isTotal ? seriesColor(0) : b.value >= 0 ? 'var(--cg-chart-positive)' : 'var(--cg-chart-negative)', opacity: b.isTotal ? 0.9 : undefined });
      rect.append(node('title', {}, `${b.isTotal ? t('chartWaterfallTotal') : sliced[b.index].label}: ${fmt(b.value, 0, b.isTotal ? undefined : b.index)}`));
      g.append(b.isTotal ? rect : point(rect, b.index, 0.9));
    }
    return svg;
  }

  if (bubble) {
    const xs = buildDomain(bubbleX);
    const span = xs.max - xs.min || 1;
    const px = (v: number): number => padL + ((v - xs.min) / span) * chartW;
    const maxSize = Math.max(...bubbleSize.map((v) => Math.max(0, v)), 0);
    for (const tick of xs.ticks) g.append(xLabel(plain(tick), px(tick)));
    sliced.forEach((d, i) => {
      const c = node('circle', { cx: px(bubbleX[i]), cy: scaleY(bubbleY[i], domain, box), r: maxSize > 0 ? bubbleRadius(bubbleSize[i], maxSize) : 8, fill: seriesColor(i), 'fill-opacity': dim(i) ? 0.25 : 0.6, stroke: seriesColor(i) });
      c.append(node('title', {}, `${d.label}: ${plain(bubbleX[i])}, ${fmt(bubbleY[i], 0, i)}${maxSize > 0 ? `, ${plain(bubbleSize[i])}` : ''}`));
      g.append(point(c, i, 1));
    });
    return svg;
  }

  if (type === 'bar' || type === 'stacked' || histogram) {
    const rects = (type === 'stacked' ? stackedRects : barRects)(values, sliced.length, domain, box, histogram ? 0.92 : undefined);
    const step = chartW / sliced.length;
    let placed = rects;
    if (useTime) {
      const group = Math.max(2, (timeX(tMin + (minGap || 1)) - timeX(tMin)) * 0.7);
      const barW = Math.max(2, group / allSeries.length);
      placed = rects.map((b) => ({ ...b, width: barW, x: timeX(times[b.index]) - (barW * allSeries.length) / 2 + b.series * barW }));
    }
    if (useTime) for (const l of timeLabels()) g.append(l);
    else sliced.forEach((d, i) => g.append(xLabel(histogram ? d.label.slice(0, 14) : d.label.slice(0, 8), padL + i * step + step / 2)));
    for (const b of placed) g.append(point(node('rect', { x: b.x, y: b.y, width: b.width, height: b.height, rx: histogram ? 1 : 3, fill: multi ? seriesColor(b.series) : seriesColor(b.index) }), b.index));
    return svg;
  }

  // Line, area and scatter
  const every = Math.max(1, Math.ceil(sliced.length / 8));
  const lines = values.map((v) => linePoints(v, domain, box).map((p, i) => (useTime ? { ...p, x: timeX(times[i]) } : p)));
  if (useTime) for (const l of timeLabels()) g.append(l);
  else sliced.forEach((d, i) => i % every === 0 && g.append(xLabel(d.label.slice(0, 8), lines[0][i].x)));
  lines.forEach((pts, s) => {
    if (type === 'area') g.append(node('path', { d: areaPath(pts, zeroY), fill: seriesColor(s), 'fill-opacity': multi ? 0.16 : 0.22 }));
    if (type !== 'scatter') g.append(node('polyline', { fill: 'none', stroke: seriesColor(s), 'stroke-width': 2.2, points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') }));
    pts.forEach((p, i) => g.append(point(node('circle', { cx: p.x, cy: p.y, r: o.selectedIndex === i ? 5 : 3.5, fill: type === 'scatter' && !multi ? seriesColor(i) : seriesColor(s) }), i, 1)));
  });
  return svg;
}
