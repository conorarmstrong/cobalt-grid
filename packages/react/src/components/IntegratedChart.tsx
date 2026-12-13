'use client';

import React, { useMemo, useRef, useState } from 'react';
import { downloadChartPng } from './chartDownload.js';
import { addLocaleText, createTranslator, type LocalePack, type LocaleCode, useLocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';
import {
  areaPath, barRects, baselineY, bubbleRadius, buildDomain, histogramBins, linePoints, pieShares, radarPoint, scaleY, stackedRects, stackExtent,
  timeTicks, treemapCells, waterfallBars, waterfallExtent, type ChartDomain, type PlotBox,
} from './chartMath.js';

// These components show strings the grid itself does not, so they bring them
addLocaleText(LAZY_LOCALE_TEXT);

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'stacked' | 'donut' | 'histogram' | 'bubble' | 'radar' | 'waterfall' | 'treemap';

/**
 * The look of a chart. Each field sets one of the `--cg-chart-*` variables on the chart, so a theme can also
 * set them in CSS. Fields you leave out keep the grid theme's value.
 */
export interface ChartTheme {
  /** Series and slice colours, in order. The first 8 are used. Any CSS colour. */
  colors?: string[];
  fontFamily?: string;
  /** Size of the axis and label text, in px. Default 10. */
  fontSize?: number;
  /** Colour of labels and the legend */
  textColor?: string;
  /** Colour of axis labels */
  mutedColor?: string;
  gridColor?: string;
  /** Colour of the zero line */
  axisColor?: string;
  background?: string;
  /** Rising bars of a waterfall */
  positiveColor?: string;
  /** Falling bars of a waterfall */
  negativeColor?: string;
}

/** How rows with the same category are combined into one point. */
export type ChartAggregation = 'none' | 'sum' | 'avg' | 'count' | 'min' | 'max';

/**
 * A chart the grid draws from its own rows. Create one with `api.createChart`. Everything in it is plain data, so
 * a list of models can be saved as JSON and restored.
 */
export interface ChartModel {
  /** Names the chart. Made up when `createChart` is given none. */
  id?: string;
  type: ChartType;
  title?: string;
  /**
   * Where the rows come from. `'rows'` (default) is the grid's rows after filters. `'pivot'` is the result of the
   * pivot, with its first column as the category and its value columns as the series. Without an active pivot
   * the chart is empty.
   */
  source?: 'rows' | 'pivot';
  /** Column key of the category. Default: the first text column. A pivot chart uses the pivot's row column. */
  category?: string;
  /** Column keys of the series, at most 8. Default: the first number column. A pivot chart uses the pivot's value columns. */
  series?: string[];
  /** Default `'none'`: one point for each row. */
  aggregation?: ChartAggregation;
  /** Place points by the date in the category column, with ticks on round dates. Rows are sorted by date. */
  timeAxis?: boolean;
  /** Histogram bins. Default: the square root of the number of values. */
  bins?: number;
  /** A click on a bar, slice or point filters the grid to that category. Clicking it again clears the filter. */
  crossFilter?: boolean;
  theme?: ChartTheme;
  height?: number;
}

export interface ChartDatum {
  label: string;
  value: number;
  /** A position for a bubble chart, or the time in milliseconds for a time axis */
  x?: number;
  /** The size of a bubble */
  size?: number;
  /** What the point stands for, such as the category value a click filters by */
  key?: unknown;
}

/** One numeric series. `values[i]` lines up with `data[i]`. */
export interface ChartSeries {
  name: string;
  values: number[];
}

export interface IntegratedChartProps {
  data: ChartDatum[];
  /**
   * Numeric series for a multi-series chart. When set, these replace the
   * `value` fields of `data` for plotting, and `data` supplies the labels.
   * At most 8 series are drawn. Pie charts use the first series only.
   */
  series?: ChartSeries[];
  type: ChartType;
  title?: string;
  /** BCP 47 locale for numbers. Without it the browser's locale is used. */
  locale?: string;
  /** Overrides for the chart's own text: legend, chart type names, text alternative. */
  localeText?: LocalePack | LocaleCode;
  /**
   * Text for a plotted value. `series` is the series index. `index` is the point
   * index, and is left out for an axis tick. Without it numbers use `locale`.
   */
  formatValue?: (value: number, series: number, index?: number) => string;
  height?: number;
  /** Look of the chart. See `ChartTheme`. */
  theme?: ChartTheme;
  /** Place points by `data[].x`, a time in milliseconds, with ticks on round dates. For bar, line, area and scatter charts. */
  timeAxis?: boolean;
  /** Histogram bins. Default: the square root of the number of values. */
  bins?: number;
  /** Index of the point drawn as chosen. The others fade. */
  selectedIndex?: number | null;
  /** Called when a bar, slice, cell or point is clicked, or activated with Enter or Space. Makes them focusable. */
  onPointClick?: (index: number, datum: ChartDatum) => void;
  /** Shows a clear-filter button while `selectedIndex` is set */
  onClearSelection?: () => void;
  /** Shows a button that opens the chart settings */
  onSettings?: () => void;
  onTypeChange?: (type: ChartType) => void;
  onClose?: () => void;
}

const MAX_POINTS = 24;
const MAX_TIME_POINTS = 200;
const MAX_HISTOGRAM_VALUES = 5000;
const MAX_SERIES = 8;
/** The colour of series `s`, from the `--cg-chart-N` variables. */
const seriesColor = (s: number) => `var(--cg-chart-${(s % 8) + 1})`;
const CHART_TYPES: ChartType[] = ['bar', 'line', 'area', 'pie', 'scatter', 'stacked', 'donut', 'histogram', 'bubble', 'radar', 'waterfall', 'treemap'];
const TYPE_KEYS = {
  bar: 'chartTypeBar',
  line: 'chartTypeLine',
  area: 'chartTypeArea',
  pie: 'chartTypePie',
  scatter: 'chartTypeScatter',
  stacked: 'chartTypeStacked',
  donut: 'chartTypeDonut',
  histogram: 'chartTypeHistogram',
  bubble: 'chartTypeBubble',
  radar: 'chartTypeRadar',
  waterfall: 'chartTypeWaterfall',
  treemap: 'chartTypeTreemap',
} as const;

/** The CSS variables a chart theme sets. */
export function chartThemeVars(theme: ChartTheme | undefined): React.CSSProperties {
  const out: Record<string, string> = {};
  if (!theme) return out;
  theme.colors?.slice(0, 8).forEach((c, i) => {
    out[`--cg-chart-${i + 1}`] = c;
  });
  if (theme.fontFamily) out['--cg-chart-font-family'] = theme.fontFamily;
  if (theme.textColor) out['--cg-chart-text'] = theme.textColor;
  if (theme.mutedColor) out['--cg-chart-muted'] = theme.mutedColor;
  if (theme.gridColor) out['--cg-chart-grid'] = theme.gridColor;
  if (theme.axisColor) out['--cg-chart-axis'] = theme.axisColor;
  if (theme.background) out['--cg-chart-bg'] = theme.background;
  if (theme.positiveColor) out['--cg-chart-positive'] = theme.positiveColor;
  if (theme.negativeColor) out['--cg-chart-negative'] = theme.negativeColor;
  return out as React.CSSProperties;
}

const TIME_FORMAT: Record<'hour' | 'day' | 'month' | 'year', Intl.DateTimeFormatOptions> = {
  hour: { month: 'short', day: 'numeric', hour: 'numeric' },
  day: { month: 'short', day: 'numeric' },
  month: { month: 'short', year: '2-digit' },
  year: { year: 'numeric' },
};

/**
 * Zero-dependency Integrated Interactive SVG Chart component
 * synced live to Cobalt Grid rows / filtered view / selection.
 */
export const IntegratedChart: React.FC<IntegratedChartProps> = ({
  data,
  series,
  type,
  title: titleProp,
  locale,
  localeText,
  formatValue,
  height = 220,
  theme,
  timeAxis = false,
  bins,
  selectedIndex = null,
  onPointClick,
  onClearSelection,
  onSettings,
  onTypeChange,
  onClose,
}) => {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const title = titleProp ?? t('chartTitle');
  const plain = (n: number) => n.toLocaleString(locale);
  const fmt = (n: number, s = 0, i?: number) => (formatValue ? formatValue(n, s, i) : plain(n));
  const typeName = (c: ChartType) => t(TYPE_KEYS[c]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const histogram = type === 'histogram';
  const useTime = timeAxis && (type === 'bar' || type === 'line' || type === 'area' || type === 'scatter') && data.length > 0 && data.every((d) => Number.isFinite(d.x));
  const isPie = type === 'pie' || type === 'donut';

  // The points the chart plots. A histogram plots its bins, and a time axis plots in date order.
  const view = useMemo(() => {
    if (histogram) {
      const source = series && series.length > 0 ? series[0].values : data.map((d) => d.value);
      const binned = histogramBins(source.slice(0, MAX_HISTOGRAM_VALUES), bins);
      const edge = (n: number) => (formatValue ? formatValue(n, 0) : n.toLocaleString(locale));
      return {
        data: binned.map((b) => ({ label: `${edge(b.from)} to ${edge(b.to)}`, value: b.count }) as ChartDatum),
        series: [{ name: t('chartHistogramCount'), values: binned.map((b) => b.count) }] as ChartSeries[],
      };
    }
    let order = data.map((_, i) => i);
    if (useTime) order = order.sort((a, b) => (data[a].x as number) - (data[b].x as number));
    const limit = useTime ? MAX_TIME_POINTS : MAX_POINTS;
    order = order.slice(0, limit);
    return {
      data: order.map((i) => data[i]),
      series: series && series.length > 0 ? series.slice(0, MAX_SERIES).map((s) => ({ name: s.name, values: order.map((i) => s.values[i] ?? 0) })) : undefined,
      order,
    };
  }, [histogram, data, series, bins, useTime, formatValue, locale, t]);
  const sliced = view.data;
  const allSeries: ChartSeries[] = view.series && view.series.length > 0 ? view.series : [{ name: t('chartSeriesValue'), values: sliced.map((d) => d.value) }];
  const multi = allSeries.length > 1;
  const seriesValues = allSeries.map((s) => sliced.map((_, i) => s.values[i] ?? 0));
  const bubble = type === 'bubble';
  // A bubble chart reads x, y and size from the first three series, or from the points themselves
  const bubbleX = bubble ? (multi ? seriesValues[0] : sliced.map((d, i) => d.x ?? i)) : [];
  const bubbleY = bubble ? (multi ? seriesValues[1] : seriesValues[0]) : [];
  const bubbleSize = bubble ? (allSeries.length > 2 ? seriesValues[2] : sliced.map((d) => d.size ?? 0)) : [];
  const fs = theme?.fontSize ?? 10;
  const waterfall = type === 'waterfall';
  const domain: ChartDomain = buildDomain(
    type === 'stacked' ? stackExtent(seriesValues, sliced.length) : waterfall ? waterfallExtent(seriesValues[0]) : bubble ? bubbleY : seriesValues.flat()
  );
  const svgW = 680;
  const svgH = height;
  const padL = 48;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const chartW = svgW - padL - padR;
  const chartH = svgH - padT - padB;
  const box: PlotBox = { left: padL, top: padT, width: chartW, height: chartH };
  const zeroY = baselineY(domain, box);
  const axes = !isPie && type !== 'radar' && type !== 'treemap';
  const labelStyle = { fontFamily: 'var(--cg-chart-font-family)' } as const;

  const summary = (() => {
    if (sliced.length === 0) return `${title}. ${t('chartNoData')}.`;
    const shown = isPie || type === 'treemap' || waterfall ? 1 : allSeries.length;
    const parts: string[] = [];
    for (let s = 0; s < shown; s++) {
      parts.push(`${allSeries[s].name}: ${sliced.map((d, i) => `${d.label} ${histogram ? plain(seriesValues[s][i]) : fmt(seriesValues[s][i], s, i)}`).join(', ')}`);
    }
    return t('chartSummary', { title, type: typeName(type), series: shown, points: sliced.length, details: parts.join('. ') });
  })();

  const chartLabel = t('chartLabel', { title, type: typeName(type) });
  const shownValue = (s: number, i: number) => (histogram ? plain(seriesValues[s][i]) : fmt(seriesValues[s][i], s, i));

  /** Hover, click and keyboard behaviour for the shape that stands for point `i` */
  const pointProps = (i: number) => {
    const props: React.SVGAttributes<SVGElement> = {
      onMouseEnter: () => setHoveredIdx(i),
      onMouseLeave: () => setHoveredIdx(null),
      style: { cursor: onPointClick ? 'pointer' : undefined },
    };
    if (onPointClick) {
      const pick = () => onPointClick(i, view.data[i]);
      Object.assign(props, {
        role: 'button',
        tabIndex: 0,
        'aria-label': `${sliced[i].label}: ${shownValue(0, i)}`,
        'aria-pressed': selectedIndex === i,
        onClick: pick,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        },
      });
    }
    return props;
  };
  const dim = (i: number) => (hoveredIdx !== null && hoveredIdx !== i) || (selectedIndex !== null && selectedIndex !== i);
  const fade = (i: number, full = 0.92) => (dim(i) ? 0.45 : full);

  // Where a point sits along x when the axis is a time axis
  const times = useTime ? sliced.map((d) => d.x as number) : [];
  const tMin = times.length ? Math.min(...times) : 0;
  const tMax = times.length ? Math.max(...times) : 0;
  const gaps = times.slice(1).map((v, i) => v - times[i]).filter((g) => g > 0);
  const minGap = gaps.length ? Math.min(...gaps) : 0;
  // Bars need room on both sides, so the axis reaches half a step past each end
  const half = type === 'bar' ? (minGap || 1) / 2 : 0;
  const timeSpan = tMax - tMin + half * 2 || 1;
  const timeX = (v: number) => padL + ((v - tMin + half) / timeSpan) * chartW;
  const timeLabel = (tick: { time: number; unit: 'hour' | 'day' | 'month' | 'year' }) => {
    try {
      return new Intl.DateTimeFormat(locale, { ...TIME_FORMAT[tick.unit], timeZone: 'UTC' }).format(tick.time);
    } catch {
      return new Date(tick.time).toISOString().slice(0, 10);
    }
  };
  const xLabel = (text: string, x: number, key: string) => (
    <text key={key} x={x} y={padT + chartH + 16} textAnchor="middle" fontSize={fs} fill="var(--cg-chart-muted)" style={labelStyle}>
      {text}
    </text>
  );
  const timeLabels = () => timeTicks(tMin - half, tMax + half, 6).map((tick) => xLabel(timeLabel(tick), timeX(tick.time), `t${tick.time}`));

  const renderChart = () => {
    if (sliced.length === 0) {
      return (
        <text x={svgW / 2} y={svgH / 2} textAnchor="middle" fill="var(--cg-chart-muted)">
          {t('chartNoData')}
        </text>
      );
    }

    if (isPie) {
      const shares = pieShares(seriesValues[0]);
      const cx = svgW * 0.34;
      const cy = svgH / 2;
      const r = Math.min(cx - 20, svgH / 2 - 14);
      let angle = -Math.PI / 2;

      return (
        <g>
          {sliced.map((d, i) => {
            const share = shares[i];
            const nextAngle = angle + share * Math.PI * 2;
            const x1 = cx + r * Math.cos(angle);
            const y1 = cy + r * Math.sin(angle);
            const x2 = cx + r * Math.cos(nextAngle);
            const y2 = cy + r * Math.sin(nextAngle);
            const largeArc = share > 0.5 ? 1 : 0;
            const path = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
            angle = nextAngle;
            // A lone slice has identical start and end points, which SVG does not draw as an arc.
            const Shape = share >= 1 ? 'circle' : 'path';
            return <Shape key={i} {...(share >= 1 ? { cx, cy, r } : { d: path })} fill={seriesColor(i)} opacity={fade(i)} {...pointProps(i)} />;
          })}
          <circle cx={cx} cy={cy} r={r * (type === 'donut' ? 0.62 : 0.46)} fill="var(--cg-chart-bg)" pointerEvents="none" />
          {sliced.slice(0, 8).map((d, i) => (
            <g key={i} transform={`translate(${svgW * 0.62}, ${20 + i * 22})`}>
              <rect width={10} height={10} rx={2} fill={seriesColor(i)} />
              <text x={16} y={9} fontSize={fs + 1} fill="var(--cg-chart-text)" style={labelStyle}>
                {d.label.slice(0, 16)}: {fmt(seriesValues[0][i], 0, i)}
              </text>
            </g>
          ))}
        </g>
      );
    }

    if (type === 'treemap') {
      const cells = treemapCells(seriesValues[0], { left: 2, top: 2, width: svgW - 4, height: svgH - 4 });
      return (
        <g>
          {cells.map((c) => (
            <g key={c.index} {...pointProps(c.index)} opacity={fade(c.index, 1)}>
              <rect x={c.x} y={c.y} width={Math.max(0, c.width - 2)} height={Math.max(0, c.height - 2)} rx={3} fill={seriesColor(c.index)} />
              {c.width > 54 && c.height > 30 && (
                <text x={c.x + 6} y={c.y + 6 + fs} fontSize={fs + 1} fill="var(--cg-accent-contrast)" style={labelStyle} pointerEvents="none">
                  {sliced[c.index].label.slice(0, Math.max(4, Math.floor(c.width / 7)))}
                  <tspan x={c.x + 6} dy={fs + 3}>
                    {fmt(c.value, 0, c.index)}
                  </tspan>
                </text>
              )}
            </g>
          ))}
        </g>
      );
    }

    if (type === 'radar') {
      const cx = svgW / 2;
      const cy = svgH / 2 + 4;
      const r = svgH / 2 - 26;
      const n = sliced.length;
      const max = Math.max(...seriesValues.flat().map((v) => Math.max(0, v)), 0) || 1;
      const ring = (f: number) =>
        sliced.map((_, i) => radarPoint(i, n, f, cx, cy, r)).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      return (
        <g>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <polygon key={f} points={ring(f)} fill="none" stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
          ))}
          {sliced.map((d, i) => {
            const end = radarPoint(i, n, 1, cx, cy, r);
            const lab = radarPoint(i, n, 1.12, cx, cy, r);
            return (
              <g key={`a${i}`}>
                <line x1={cx} y1={cy} x2={end.x} y2={end.y} stroke="var(--cg-chart-grid)" />
                <text x={lab.x} y={lab.y + 3} textAnchor={Math.abs(lab.x - cx) < 6 ? 'middle' : lab.x > cx ? 'start' : 'end'} fontSize={fs} fill="var(--cg-chart-muted)" style={labelStyle}>
                  {d.label.slice(0, 10)}
                </text>
              </g>
            );
          })}
          {seriesValues.map((vals, si) => {
            const pts = vals.map((v, i) => radarPoint(i, n, Math.max(0, v) / max, cx, cy, r));
            return (
              <g key={si}>
                <polygon points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill={seriesColor(si)} fillOpacity={0.18} stroke={seriesColor(si)} strokeWidth={2} />
                {pts.map((p, i) => (
                  <circle key={i} cx={p.x} cy={p.y} r={hoveredIdx === i ? 5 : 3.2} fill={seriesColor(si)} {...pointProps(i)} />
                ))}
              </g>
            );
          })}
        </g>
      );
    }

    if (waterfall) {
      const bars = waterfallBars(seriesValues[0], domain, box);
      const step = chartW / bars.length;
      return (
        <g>
          {bars.map((b) => (
            <text key={`l${b.index}`} x={padL + b.index * step + step / 2} y={padT + chartH + 16} textAnchor="middle" fontSize={fs} fill="var(--cg-chart-muted)" style={labelStyle}>
              {(b.isTotal ? t('chartWaterfallTotal') : sliced[b.index].label).slice(0, 8)}
            </text>
          ))}
          {bars.map((b) => (
            <rect
              key={b.index}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx={3}
              fill={b.isTotal ? seriesColor(0) : b.value >= 0 ? 'var(--cg-chart-positive)' : 'var(--cg-chart-negative)'}
              opacity={b.isTotal ? 0.9 : fade(b.index, 0.9)}
              {...(b.isTotal ? { onMouseEnter: undefined } : pointProps(b.index))}
            >
              <title>{`${b.isTotal ? t('chartWaterfallTotal') : sliced[b.index].label}: ${fmt(b.value, 0, b.isTotal ? undefined : b.index)}`}</title>
            </rect>
          ))}
        </g>
      );
    }

    if (bubble) {
      const xDomain = buildDomain(bubbleX);
      const xSpan = xDomain.max - xDomain.min || 1;
      const px = (v: number) => padL + ((v - xDomain.min) / xSpan) * chartW;
      const maxSize = Math.max(...bubbleSize.map((v) => Math.max(0, v)), 0);
      return (
        <g>
          {xDomain.ticks.map((tick) => (
            <text key={`x${tick}`} x={px(tick)} y={padT + chartH + 16} textAnchor="middle" fontSize={fs} fill="var(--cg-chart-muted)" style={labelStyle}>
              {plain(tick)}
            </text>
          ))}
          {sliced.map((d, i) => (
            <circle
              key={i}
              cx={px(bubbleX[i])}
              cy={scaleY(bubbleY[i], domain, box)}
              r={maxSize > 0 ? bubbleRadius(bubbleSize[i], maxSize) : 8}
              fill={seriesColor(i)}
              fillOpacity={dim(i) ? 0.25 : 0.6}
              stroke={seriesColor(i)}
              {...pointProps(i)}
            >
              <title>{`${d.label}: ${plain(bubbleX[i])}, ${fmt(bubbleY[i], 0, i)}${maxSize > 0 ? `, ${plain(bubbleSize[i])}` : ''}`}</title>
            </circle>
          ))}
        </g>
      );
    }

    if (type === 'bar' || type === 'stacked' || histogram) {
      const rects = (type === 'stacked' ? stackedRects : barRects)(seriesValues, sliced.length, domain, box, histogram ? 0.92 : undefined);
      const step = chartW / sliced.length;
      let placed = rects;
      if (useTime) {
        const group = Math.max(2, (timeX(tMin + (minGap || 1)) - timeX(tMin)) * 0.7);
        const barW = Math.max(2, group / allSeries.length);
        placed = rects.map((b) => ({ ...b, width: barW, x: timeX(times[b.index]) - (barW * allSeries.length) / 2 + b.series * barW }));
      }
      return (
        <g>
          {useTime
            ? timeLabels()
            : sliced.map((d, i) => xLabel(histogram ? d.label.slice(0, 14) : d.label.slice(0, 8), padL + i * step + step / 2, `l${i}`))}
          {placed.map((b) => (
            <rect
              key={`${b.series}-${b.index}`}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx={histogram ? 1 : 3}
              fill={multi ? seriesColor(b.series) : seriesColor(b.index)}
              opacity={fade(b.index, 0.9)}
              {...pointProps(b.index)}
            />
          ))}
        </g>
      );
    }

    // Line / Area / Scatter
    const labelEvery = Math.max(1, Math.ceil(sliced.length / 8));
    const lines = seriesValues.map((v) => linePoints(v, domain, box).map((p, i) => (useTime ? { ...p, x: timeX(times[i]) } : p)));
    return (
      <g>
        {useTime ? timeLabels() : sliced.map((d, i) => (i % labelEvery === 0 ? xLabel(d.label.slice(0, 8), lines[0][i].x, `l${i}`) : null))}
        {lines.map((pts, s) => (
          <g key={s}>
            {type === 'area' && <path d={areaPath(pts, zeroY)} fill={seriesColor(s)} fillOpacity={multi ? 0.16 : 0.22} />}
            {type !== 'scatter' && (
              <polyline fill="none" stroke={seriesColor(s)} strokeWidth={2.2} points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} />
            )}
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={hoveredIdx === i ? 5.5 : selectedIndex === i ? 5 : 3.5}
                fill={type === 'scatter' && !multi ? seriesColor(i) : seriesColor(s)}
                {...pointProps(i)}
              />
            ))}
          </g>
        ))}
      </g>
    );
  };

  return (
    <div className="cg-chart-drawer" style={chartThemeVars(theme)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 13 }}>{title}</strong>
          {hoveredIdx !== null && sliced[hoveredIdx] && (
            <span className="cg-badge">
              {sliced[hoveredIdx].label}:{' '}
              {isPie || !multi || histogram
                ? shownValue(0, hoveredIdx)
                : allSeries.map((s, si) => `${s.name} ${fmt(seriesValues[si][hoveredIdx], si, hoveredIdx)}`).join(', ')}
            </span>
          )}
          {selectedIndex !== null && onClearSelection && (
            <button type="button" className="cg-btn cg-btn-primary" onClick={onClearSelection}>
              {t('chartClearFilter')}
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {CHART_TYPES.map((c) => (
            <button
              key={c}
              type="button"
              className={`cg-btn ${type === c ? 'cg-btn-primary' : ''}`}
              aria-pressed={type === c}
              onClick={() => onTypeChange?.(c)}
            >
              {typeName(c)}
            </button>
          ))}
          {onSettings && (
            <button type="button" className="cg-btn" onClick={onSettings}>
              {t('chartSettings')}
            </button>
          )}
          <button
            type="button"
            className="cg-btn"
            onClick={() => svgRef.current && void downloadChartPng(svgRef.current, title)}
            disabled={sliced.length === 0}
          >
            {t('chartDownload')}
          </button>
          {onClose && (
            <button type="button" className="cg-btn" onClick={onClose} aria-label={t('chartClose')} title={t('chartClose')}>
              ✕
            </button>
          )}
        </div>
      </div>
      {multi && !isPie && type !== 'treemap' && !waterfall && !histogram && (
        <ul
          aria-label={t('chartLegend')}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 12, listStyle: 'none', margin: '0 0 6px', padding: 0, fontSize: fs + 1 }}
        >
          {allSeries.map((s, si) => (
            <li key={si} style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--cg-chart-text)' }}>
              <span
                aria-hidden="true"
                style={{ width: 10, height: 10, borderRadius: 2, background: seriesColor(si), display: 'inline-block' }}
              />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <svg
        ref={svgRef}
        role={onPointClick ? 'group' : 'img'}
        aria-label={chartLabel}
        width="100%"
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        fontFamily="var(--cg-chart-font-family)"
        style={{ display: 'block', overflow: 'visible' }}
      >
        <title>{chartLabel}</title>
        <desc>{summary}</desc>
        {axes && sliced.length > 0 && (
          <g>
            {domain.ticks.map((tick) => {
              const y = scaleY(tick, domain, box);
              return (
                <g key={tick}>
                  <line x1={padL} y1={y} x2={svgW - padR} y2={y} stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize={fs} fill="var(--cg-chart-muted)" style={labelStyle}>
                    {histogram ? plain(tick) : fmt(tick, 0)}
                  </text>
                </g>
              );
            })}
            <line
              className="cg-chart-zero"
              x1={padL}
              y1={zeroY}
              x2={svgW - padR}
              y2={zeroY}
              stroke="var(--cg-chart-axis)"
              strokeWidth={1.2}
            />
          </g>
        )}
        {renderChart()}
      </svg>
    </div>
  );
};
