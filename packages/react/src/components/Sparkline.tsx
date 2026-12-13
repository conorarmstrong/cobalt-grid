import React from 'react';
import type { SparklineConfig } from '@cobalt-grid/core';

export interface SparklineProps {
  values: number[];
  config?: SparklineConfig;
  width?: number;
  height?: number;
  /** Accessible name. Default `Sparkline`. */
  label?: string;
}

const SLICE_COLORS = ['var(--cg-chart-1)', 'var(--cg-chart-2)', 'var(--cg-chart-3)', 'var(--cg-chart-4)', 'var(--cg-chart-5)', 'var(--cg-chart-6)', 'var(--cg-chart-7)', 'var(--cg-chart-8)'];

/** The indexes of the points to mark, from the finite values */
function markedIndexes(values: number[], markers: SparklineConfig['markers']): Map<number, 'min' | 'max' | 'first' | 'last'> {
  const out = new Map<number, 'min' | 'max' | 'first' | 'last'>();
  if (!markers || markers.length === 0) return out;
  const at = values.flatMap((v, i) => (Number.isFinite(v) ? [i] : []));
  if (at.length === 0) return out;
  // Later markers win, so min and max show over first and last
  if (markers.includes('first')) out.set(at[0], 'first');
  if (markers.includes('last')) out.set(at[at.length - 1], 'last');
  if (markers.includes('min')) out.set(at.reduce((m, i) => (values[i] < values[m] ? i : m), at[0]), 'min');
  if (markers.includes('max')) out.set(at.reduce((m, i) => (values[i] > values[m] ? i : m), at[0]), 'max');
  return out;
}

/**
 * Zero-dependency SVG Sparkline supporting line, area, bar, win/loss, bullet, pie, timeline and arrow micro-charts.
 */
export const Sparkline: React.FC<SparklineProps> = ({
  values,
  config = { type: 'line' },
  width = 110,
  height = 24,
  label = 'Sparkline',
}) => {
  if (!Array.isArray(values) || values.length === 0) return null;

  const pad = 2;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return null;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const color = config.color ?? 'var(--cg-accent, #6366f1)';
  const negColor = config.negativeColor ?? '#ef4444';
  const marks = markedIndexes(values, config.markers);
  const markColor = (kind: 'min' | 'max' | 'first' | 'last') => (kind === 'min' ? (config.minColor ?? '#ef4444') : kind === 'max' ? (config.maxColor ?? '#22c55e') : color);
  const tip = (i: number) => (config.tooltip ? <title>{values[i].toLocaleString()}</title> : null);
  const axisLine = (y: number) => (config.axis ? <line x1={pad} x2={width - pad} y1={y} y2={y} stroke="var(--cg-border-strong, #94a3b8)" strokeWidth={1} /> : null);

  if (config.type === 'bullet') {
    // The first value is the result, the second the target, and the rest are the limits of the bands behind
    const [actual, target, ...bands] = values.map((v) => (Number.isFinite(v) ? v : 0));
    const top = config.max ?? Math.max(actual, target ?? 0, ...bands, 1);
    const x = (v: number) => pad + (Math.max(0, Math.min(top, v)) / top) * w;
    const sorted = [...bands].sort((a, b) => b - a);
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <rect x={pad} y={pad} width={w} height={h} rx={2} fill="var(--cg-border, #e2e8f0)" />
        {sorted.map((b, i) => (
          <rect key={i} x={pad} y={pad} width={x(b) - pad} height={h} rx={2} fill="var(--cg-border-strong, #cbd5e1)" fillOpacity={0.35 + (0.4 * (sorted.length - i)) / sorted.length} />
        ))}
        <rect x={pad} y={pad + h * 0.3} width={Math.max(0, x(actual) - pad)} height={h * 0.4} rx={1} fill={actual < 0 ? negColor : color}>
          {config.tooltip && <title>{actual.toLocaleString()}</title>}
        </rect>
        {target !== undefined && (
          <line x1={x(target)} x2={x(target)} y1={pad + h * 0.12} y2={pad + h * 0.88} stroke="var(--cg-text, #0f172a)" strokeWidth={2}>
            {config.tooltip && <title>{target.toLocaleString()}</title>}
          </line>
        )}
      </svg>
    );
  }

  if (config.type === 'pie') {
    const parts = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const total = parts.reduce((s, v) => s + v, 0);
    if (total <= 0) return null;
    const r = Math.min(h, w) / 2;
    const cx = width / 2;
    const cy = height / 2;
    let angle = -Math.PI / 2;
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {parts.map((v, i) => {
          if (v === 0) return null;
          const fill = SLICE_COLORS[i % SLICE_COLORS.length];
          const next = angle + (v / total) * Math.PI * 2;
          const from = angle;
          angle = next;
          // A lone slice has the same start and end, which SVG does not draw as an arc
          if (v === total) return <circle key={i} cx={cx} cy={cy} r={r} fill={fill}>{tip(i)}</circle>;
          const d = `M ${cx} ${cy} L ${(cx + r * Math.cos(from)).toFixed(2)} ${(cy + r * Math.sin(from)).toFixed(2)} A ${r} ${r} 0 ${next - from > Math.PI ? 1 : 0} 1 ${(cx + r * Math.cos(next)).toFixed(2)} ${(cy + r * Math.sin(next)).toFixed(2)} Z`;
          return <path key={i} d={d} fill={fill}>{tip(i)}</path>;
        })}
      </svg>
    );
  }

  if (config.type === 'timeline') {
    const midY = height / 2;
    const x = (v: number) => pad + 3 + ((v - min) / span) * (w - 6);
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <line x1={pad} x2={width - pad} y1={midY} y2={midY} stroke="var(--cg-border-strong, #94a3b8)" strokeWidth={1.5} />
        {values.map((v, i) =>
          Number.isFinite(v) ? (
            <circle key={i} cx={x(v)} cy={midY} r={marks.has(i) ? 4 : 3} fill={marks.has(i) ? markColor(marks.get(i)!) : color}>
              {tip(i)}
            </circle>
          ) : null
        )}
      </svg>
    );
  }

  if (config.type === 'arrows') {
    const size = Math.min(h, 12);
    const step = Math.min(size + 3, w / values.length);
    const usedW = step * values.length;
    const start = (width - usedW) / 2 + step / 2;
    const midY = height / 2;
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {values.map((v, i) => {
          if (!Number.isFinite(v)) return null;
          const cx = start + i * step;
          const half = Math.min(size, step) / 2;
          if (v === 0) {
            return (
              <line key={i} x1={cx - half} x2={cx + half} y1={midY} y2={midY} stroke="var(--cg-text-muted, #64748b)" strokeWidth={2}>
                {tip(i)}
              </line>
            );
          }
          const up = v > 0;
          const points = up
            ? `${cx},${midY - half} ${cx + half},${midY + half} ${cx - half},${midY + half}`
            : `${cx},${midY + half} ${cx + half},${midY - half} ${cx - half},${midY - half}`;
          return (
            <polygon key={i} points={points} fill={up ? color : negColor}>
              {tip(i)}
            </polygon>
          );
        })}
      </svg>
    );
  }

  if (config.type === 'bar' || config.type === 'winloss') {
    const barW = Math.max(2, w / values.length - 1.5);
    const midY = pad + h / 2;
    const base = Math.min(0, min);
    const baseY = config.type === 'winloss' ? midY : pad + h - ((0 - base) / (max - base || 1)) * h;
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {axisLine(baseY)}
        {values.map((v, i) => {
          if (!Number.isFinite(v)) return null;
          const x = pad + (i * w) / values.length;
          const mark = marks.get(i);
          if (config.type === 'winloss') {
            const isPos = v >= 0;
            return (
              <rect
                key={i}
                x={x}
                y={isPos ? pad : midY + 1}
                width={barW}
                height={h / 2 - 1}
                rx={1}
                fill={mark ? markColor(mark) : isPos ? color : negColor}
              >
                {tip(i)}
              </rect>
            );
          }
          const barH = Math.max(2, ((v - Math.min(0, min)) / (max - Math.min(0, min) || 1)) * h);
          return (
            <rect
              key={i}
              x={x}
              y={pad + h - barH}
              width={barW}
              height={barH}
              rx={1}
              fill={mark ? markColor(mark) : v < 0 ? negColor : color}
            >
              {tip(i)}
            </rect>
          );
        })}
      </svg>
    );
  }

  const points = values.flatMap((v, i) => {
    if (!Number.isFinite(v)) return [];
    const x = pad + (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w);
    const y = pad + h - ((v - min) / span) * h;
    return [{ x, y, i }];
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${points[0].x.toFixed(1)},${pad + h} L ${points
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' L ')} L ${points[points.length - 1].x.toFixed(1)},${pad + h} Z`;
  // Zero, when the values reach it, else the bottom of the chart
  const zeroY = min <= 0 && max >= 0 ? pad + h - ((0 - min) / span) * h : pad + h;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      {axisLine(zeroY)}
      {config.type === 'area' && (
        <path d={areaPath} fill={color} fillOpacity={config.fillOpacity ?? 0.22} />
      )}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      {(config.showPoints || marks.size > 0) &&
        points.map((p) => {
          const mark = marks.get(p.i);
          if (!config.showPoints && !mark) return null;
          return <circle key={p.i} cx={p.x} cy={p.y} r={mark ? 3 : 2} fill={mark ? markColor(mark) : color} />;
        })}
      {config.tooltip &&
        points.map((p) => (
          <circle key={`t${p.i}`} cx={p.x} cy={p.y} r={5} fill="transparent" pointerEvents="all">
            {tip(p.i)}
          </circle>
        ))}
    </svg>
  );
};
