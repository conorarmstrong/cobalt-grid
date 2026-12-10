import React, { useState } from 'react';

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter';

export interface ChartDatum {
  label: string;
  value: number;
  x?: number;
}

export interface IntegratedChartProps {
  data: ChartDatum[];
  type: ChartType;
  title?: string;
  height?: number;
  onTypeChange?: (type: ChartType) => void;
  onClose?: () => void;
}

const PALETTE = ['#6366f1', '#22c55e', '#38bdf8', '#f59e0b', '#ec4899', '#a855f7', '#14b8a6', '#f97316'];

/**
 * Zero-dependency Integrated Interactive SVG Chart component
 * synced live to Cobalt Grid rows / filtered view / selection.
 */
export const IntegratedChart: React.FC<IntegratedChartProps> = ({
  data,
  type,
  title = 'Integrated Chart',
  height = 220,
  onTypeChange,
  onClose,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const sliced = data.slice(0, 24);
  const minVal = Math.min(0, ...sliced.map((d) => d.value));
  const topVal = Math.max(0, ...sliced.map((d) => d.value));
  const maxVal = topVal === minVal ? 1 : topVal;
  const svgW = 680;
  const svgH = height;
  const padL = 48;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const chartW = svgW - padL - padR;
  const chartH = svgH - padT - padB;
  const yOf = (v: number) => padT + chartH - ((v - minVal) / (maxVal - minVal)) * chartH;

  const renderChart = () => {
    if (sliced.length === 0) {
      return (
        <text x={svgW / 2} y={svgH / 2} textAnchor="middle" fill="var(--cg-text-muted)">
          No numeric data to plot
        </text>
      );
    }

    if (type === 'pie') {
      const total = sliced.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
      const cx = svgW * 0.34;
      const cy = svgH / 2;
      const r = Math.min(cx - 20, svgH / 2 - 14);
      let angle = -Math.PI / 2;

      return (
        <g>
          {sliced.map((d, i) => {
            const share = Math.max(0, d.value) / total;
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
          <circle cx={cx} cy={cy} r={r * 0.46} fill="var(--cg-surface)" />
          {sliced.slice(0, 8).map((d, i) => (
            <g key={i} transform={`translate(${svgW * 0.62}, ${20 + i * 22})`}>
              <rect width={10} height={10} rx={2} fill={PALETTE[i % PALETTE.length]} />
              <text x={16} y={9} fontSize={11} fill="var(--cg-text)">
                {d.label.slice(0, 16)}: {d.value.toLocaleString()}
              </text>
            </g>
          ))}
        </g>
      );
    }

    const stepX = chartW / Math.max(1, sliced.length);

    if (type === 'bar') {
      const barW = Math.max(6, stepX * 0.62);
      return (
        <g>
          {sliced.map((d, i) => {
            const x = padL + i * stepX + (stepX - barW) / 2;
            const y = Math.min(yOf(d.value), yOf(0));
            const h = Math.abs(yOf(d.value) - yOf(0));
            return (
              <g
                key={i}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={3}
                  fill={PALETTE[i % PALETTE.length]}
                  opacity={hoveredIdx === null || hoveredIdx === i ? 0.9 : 0.45}
                />
                <text
                  x={x + barW / 2}
                  y={padT + chartH + 16}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--cg-text-muted)"
                >
                  {d.label.slice(0, 8)}
                </text>
              </g>
            );
          })}
        </g>
      );
    }

    // Line / Area / Scatter
    const pts = sliced.map((d, i) => ({
      x: padL + (sliced.length === 1 ? chartW / 2 : (i / (sliced.length - 1)) * chartW),
      y: yOf(d.value),
      datum: d,
    }));

    const lineStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `M ${pts[0].x},${yOf(0)} L ${pts
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' L ')} L ${pts[pts.length - 1].x},${yOf(0)} Z`;

    return (
      <g>
        {type === 'area' && <path d={areaPath} fill={PALETTE[0]} fillOpacity={0.22} />}
        {type !== 'scatter' && (
          <polyline fill="none" stroke={PALETTE[0]} strokeWidth={2.2} points={lineStr} />
        )}
        {pts.map((p, i) => (
          <g
            key={i}
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx(null)}
            style={{ cursor: 'pointer' }}
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={hoveredIdx === i ? 5.5 : 3.5}
              fill={PALETTE[type === 'scatter' ? i % PALETTE.length : 0]}
            />
            {i % Math.max(1, Math.ceil(sliced.length / 8)) === 0 && (
              <text
                x={p.x}
                y={padT + chartH + 16}
                textAnchor="middle"
                fontSize={10}
                fill="var(--cg-text-muted)"
              >
                {p.datum.label.slice(0, 8)}
              </text>
            )}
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
              {sliced[hoveredIdx].label}: {sliced[hoveredIdx].value.toLocaleString()}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {(['bar', 'line', 'area', 'pie', 'scatter'] as ChartType[]).map((t) => (
            <button
              key={t}
              type="button"
              className={`cg-btn ${type === t ? 'cg-btn-primary' : ''}`}
              onClick={() => onTypeChange?.(t)}
            >
              {t}
            </button>
          ))}
          {onClose && (
            <button type="button" className="cg-btn" onClick={onClose}>
              ✕
            </button>
          )}
        </div>
      </div>
      <svg
        width="100%"
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ display: 'block', overflow: 'visible' }}
      >
        {type !== 'pie' && (
          <g>
            {[0, 0.5, 1].map((ratio, idx) => {
              const y = padT + chartH * (1 - ratio);
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="var(--cg-border)"
                    strokeDasharray="3 3"
                  />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize={10} fill="var(--cg-text-muted)">
                    {(minVal + (maxVal - minVal) * ratio).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {renderChart()}
      </svg>
    </div>
  );
};
