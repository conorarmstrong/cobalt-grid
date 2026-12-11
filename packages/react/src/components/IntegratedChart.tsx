'use client';

import React, { useMemo, useRef, useState } from 'react';
import { downloadChartPng } from './chartDownload.js';
import { addLocaleText, createTranslator, type LocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';
import { areaPath, barRects, baselineY, buildDomain, linePoints, pieShares, scaleY, stackedRects, stackExtent, type PlotBox } from './chartMath.js';

// These components show strings the grid itself does not, so they bring them
addLocaleText(LAZY_LOCALE_TEXT);

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'stacked' | 'donut';

export interface ChartDatum {
  label: string;
  value: number;
  x?: number;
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
  localeText?: Partial<LocaleText>;
  /**
   * Text for a plotted value. `series` is the series index. `index` is the point
   * index, and is left out for an axis tick. Without it numbers use `locale`.
   */
  formatValue?: (value: number, series: number, index?: number) => string;
  height?: number;
  onTypeChange?: (type: ChartType) => void;
  onClose?: () => void;
}

const MAX_POINTS = 24;
const MAX_SERIES = 8;
const PALETTE = ['var(--cg-accent)', '#22c55e', '#38bdf8', '#f59e0b', '#ec4899', '#a855f7', '#14b8a6', '#f97316'];
const CHART_TYPES: ChartType[] = ['bar', 'line', 'area', 'pie', 'scatter', 'stacked', 'donut'];
const TYPE_KEYS = {
  bar: 'chartTypeBar',
  line: 'chartTypeLine',
  area: 'chartTypeArea',
  pie: 'chartTypePie',
  scatter: 'chartTypeScatter',
  stacked: 'chartTypeStacked',
  donut: 'chartTypeDonut',
} as const;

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
  onTypeChange,
  onClose,
}) => {
  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const title = titleProp ?? t('chartTitle');
  const fmt = (n: number, s = 0, i?: number) => (formatValue ? formatValue(n, s, i) : n.toLocaleString(locale));
  const typeName = (c: ChartType) => t(TYPE_KEYS[c]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const sliced = data.slice(0, MAX_POINTS);
  const allSeries: ChartSeries[] =
    series && series.length > 0
      ? series.slice(0, MAX_SERIES)
      : [{ name: t('chartSeriesValue'), values: sliced.map((d) => d.value) }];
  const multi = allSeries.length > 1;
  const seriesValues = allSeries.map((s) => sliced.map((_, i) => s.values[i] ?? 0));
  const isPie = type === 'pie' || type === 'donut';
  const domain = buildDomain(type === 'stacked' ? stackExtent(seriesValues, sliced.length) : seriesValues.flat());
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
  const seriesColor = (s: number) => PALETTE[s % PALETTE.length];

  const summary = (() => {
    if (sliced.length === 0) return `${title}. ${t('chartNoData')}.`;
    const shown = isPie ? 1 : allSeries.length;
    const parts: string[] = [];
    for (let s = 0; s < shown; s++) {
      parts.push(`${allSeries[s].name}: ${sliced.map((d, i) => `${d.label} ${fmt(seriesValues[s][i], s, i)}`).join(', ')}`);
    }
    return t('chartSummary', { title, type: typeName(type), series: shown, points: sliced.length, details: parts.join('. ') });
  })();

  const chartLabel = t('chartLabel', { title, type: typeName(type) });

  const renderChart = () => {
    if (sliced.length === 0) {
      return (
        <text x={svgW / 2} y={svgH / 2} textAnchor="middle" fill="var(--cg-text-muted)">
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
            return (
              <Shape
                key={i}
                {...(share >= 1 ? { cx, cy, r } : { d: path })}
                fill={PALETTE[i % PALETTE.length]}
                opacity={hoveredIdx === null || hoveredIdx === i ? 0.92 : 0.45}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              />
            );
          })}
          <circle cx={cx} cy={cy} r={r * (type === 'donut' ? 0.62 : 0.46)} fill="var(--cg-surface)" />
          {sliced.slice(0, 8).map((d, i) => (
            <g key={i} transform={`translate(${svgW * 0.62}, ${20 + i * 22})`}>
              <rect width={10} height={10} rx={2} fill={PALETTE[i % PALETTE.length]} />
              <text x={16} y={9} fontSize={11} fill="var(--cg-text)">
                {d.label.slice(0, 16)}: {fmt(seriesValues[0][i], 0, i)}
              </text>
            </g>
          ))}
        </g>
      );
    }

    if (type === 'bar' || type === 'stacked') {
      const rects = (type === 'stacked' ? stackedRects : barRects)(seriesValues, sliced.length, domain, box);
      const step = chartW / sliced.length;
      return (
        <g>
          {sliced.map((d, i) => (
            <text
              key={`l${i}`}
              x={padL + i * step + step / 2}
              y={padT + chartH + 16}
              textAnchor="middle"
              fontSize={10}
              fill="var(--cg-text-muted)"
            >
              {d.label.slice(0, 8)}
            </text>
          ))}
          {rects.map((b) => (
            <rect
              key={`${b.series}-${b.index}`}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx={3}
              fill={multi ? seriesColor(b.series) : PALETTE[b.index % PALETTE.length]}
              opacity={hoveredIdx === null || hoveredIdx === b.index ? 0.9 : 0.45}
              onMouseEnter={() => setHoveredIdx(b.index)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: 'pointer' }}
            />
          ))}
        </g>
      );
    }

    // Line / Area / Scatter
    const labelEvery = Math.max(1, Math.ceil(sliced.length / 8));
    const lines = seriesValues.map((v) => linePoints(v, domain, box));
    return (
      <g>
        {sliced.map((d, i) =>
          i % labelEvery === 0 ? (
            <text
              key={`l${i}`}
              x={lines[0][i].x}
              y={padT + chartH + 16}
              textAnchor="middle"
              fontSize={10}
              fill="var(--cg-text-muted)"
            >
              {d.label.slice(0, 8)}
            </text>
          ) : null,
        )}
        {lines.map((pts, s) => (
          <g key={s}>
            {type === 'area' && (
              <path d={areaPath(pts, zeroY)} fill={seriesColor(s)} fillOpacity={multi ? 0.16 : 0.22} />
            )}
            {type !== 'scatter' && (
              <polyline
                fill="none"
                stroke={seriesColor(s)}
                strokeWidth={2.2}
                points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              />
            )}
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={hoveredIdx === i ? 5.5 : 3.5}
                fill={type === 'scatter' && !multi ? PALETTE[i % PALETTE.length] : seriesColor(s)}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              />
            ))}
          </g>
        ))}
      </g>
    );
  };

  return (
    <div className="cg-chart-drawer">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 13 }}>{title}</strong>
          {hoveredIdx !== null && sliced[hoveredIdx] && (
            <span className="cg-badge">
              {sliced[hoveredIdx].label}:{' '}
              {isPie || !multi
                ? fmt(seriesValues[0][hoveredIdx], 0, hoveredIdx)
                : allSeries.map((s, si) => `${s.name} ${fmt(seriesValues[si][hoveredIdx], si, hoveredIdx)}`).join(', ')}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {CHART_TYPES.map((c) => (
            <button
              key={c}
              type="button"
              className={`cg-btn ${type === c ? 'cg-btn-primary' : ''}`}
              onClick={() => onTypeChange?.(c)}
            >
              {typeName(c)}
            </button>
          ))}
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
      {multi && !isPie && (
        <ul
          aria-label={t('chartLegend')}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 12, listStyle: 'none', margin: '0 0 6px', padding: 0, fontSize: 11 }}
        >
          {allSeries.map((s, si) => (
            <li key={si} style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--cg-text)' }}>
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
        role="img"
        aria-label={chartLabel}
        width="100%"
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ display: 'block', overflow: 'visible' }}
      >
        <title>{chartLabel}</title>
        <desc>{summary}</desc>
        {!isPie && sliced.length > 0 && (
          <g>
            {domain.ticks.map((tick) => {
              const y = scaleY(tick, domain, box);
              return (
                <g key={tick}>
                  <line x1={padL} y1={y} x2={svgW - padR} y2={y} stroke="var(--cg-border)" strokeDasharray="3 3" />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize={10} fill="var(--cg-text-muted)">
                    {fmt(tick, 0)}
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
              stroke="var(--cg-border-strong)"
              strokeWidth={1.2}
            />
          </g>
        )}
        {renderChart()}
      </svg>
    </div>
  );
};
