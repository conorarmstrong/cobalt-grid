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

/**
 * Zero-dependency SVG Sparkline supporting line, area, bar, and win/loss micro-charts.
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

  if (config.type === 'bar' || config.type === 'winloss') {
    const barW = Math.max(2, w / values.length - 1.5);
    const midY = pad + h / 2;
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label={label}>
        {values.map((v, i) => {
          if (!Number.isFinite(v)) return null;
          const x = pad + (i * w) / values.length;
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
                fill={isPos ? color : negColor}
              />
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
              fill={v < 0 ? negColor : color}
            />
          );
        })}
      </svg>
    );
  }

  const points = values.flatMap((v, i) => {
    if (!Number.isFinite(v)) return [];
    const x = pad + (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w);
    const y = pad + h - ((v - min) / span) * h;
    return [{ x, y }];
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${points[0].x.toFixed(1)},${pad + h} L ${points
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' L ')} L ${points[points.length - 1].x.toFixed(1)},${pad + h} Z`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label={label}>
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
      {config.showPoints &&
        points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={2} fill={color} />)}
    </svg>
  );
};
