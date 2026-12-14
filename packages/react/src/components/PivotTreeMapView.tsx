'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { pivotTreeMapLeaves, type GridEngine } from '@cobalt-grid/core';
import { layoutTreeMap } from '@cobalt-grid/core/internal/charts';
import { themeClassFor, type CobaltGridThemeSetting } from './autoTheme.js';
import { createTranslator, useLocaleText, type LocalePack, type LocaleCode } from './grid/locale.js';

export interface PivotTreeMapProps<T = Record<string, unknown>> {
  /** The engine of the grid. Its pivot must be on, with a row group column and a value. */
  engine: GridEngine<T>;
  /** Which of the pivot's `valueColumns` sizes the cells. Default 0. */
  valueIndex?: number;
  /** Width of the drawing in pixels. Default 600. */
  width?: number;
  /** Height of the drawing in pixels. Default 320. */
  height?: number;
  /** BCP 47 locale for numbers. Without it the browser's locale is used. */
  locale?: string;
  /** Called with the labels of a cell, outermost group first, when it is clicked or chosen with Enter or Space. */
  onCellClick?: (path: string[]) => void;
  localeText?: LocalePack | LocaleCode;
  theme?: CobaltGridThemeSetting;
  dir?: 'ltr' | 'rtl';
  className?: string;
  style?: React.CSSProperties;
}

const PALETTE = ['#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0d9488', '#ea580c', '#475569'];

/**
 * A tree map of a pivot: one rectangle for each row of the pivot, sized by a value, nested by the row
 * group columns. The drawing is plain SVG and follows the engine, so it changes with the pivot.
 */
export function PivotTreeMapView<T = Record<string, unknown>>({
  engine,
  valueIndex = 0,
  width = 600,
  height = 320,
  locale,
  onCellClick,
  localeText,
  theme = 'obsidian',
  dir,
  className,
  style,
}: PivotTreeMapProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [state, setState] = useState(() => engine.getState());
  useEffect(() => {
    setState((prev) => (prev === engine.getState() ? prev : engine.getState()));
    return engine.subscribe((next) => setState(next));
  }, [engine]);
  const pivot = state.pivot;
  const active = pivot.enabled && pivot.valueColumns.length > 0;
  const rects = useMemo(() => {
    if (!active) return [];
    const leaves = pivotTreeMapLeaves(pivot, state.columns, engine.getPivotColumns(), state.processedRows, valueIndex);
    return layoutTreeMap(leaves, width, height);
  }, [active, pivot, state.columns, state.processedRows, engine, valueIndex, width, height]);
  const vc = pivot.valueColumns[valueIndex];
  const valueName = vc ? (vc.label ?? state.columns.find((c) => c.key === vc.colKey)?.title ?? vc.colKey) : '';
  const fmt = (n: number): string => n.toLocaleString(locale);
  const themeClass = themeClassFor(theme);
  const label = t('pivotTreeMapLabel', { value: valueName });

  if (rects.length === 0) {
    return (
      <p className={`cg-vars cg-pivot-treemap-empty ${themeClass}${className ? ` ${className}` : ''}`} style={style} dir={dir}>
        {t('pivotTreeMapEmpty')}
      </p>
    );
  }
  return (
    <svg
      className={`cg-vars cg-pivot-treemap ${themeClass}${className ? ` ${className}` : ''}`}
      style={style}
      direction={dir}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="group"
      aria-label={label}
    >
      {rects.map((r) => {
        const name = r.path[r.path.length - 1];
        const text = t('pivotTreeMapCell', { label: r.path.join(' / '), value: fmt(r.value) });
        const colour = PALETTE[r.top % PALETTE.length];
        const act = onCellClick && r.leaf;
        return (
          <g
            key={r.path.join('\u0001')}
            className="cg-pivot-treemap-cell"
            role={act ? 'button' : 'img'}
            aria-label={text}
            tabIndex={act ? 0 : undefined}
            onClick={act ? () => onCellClick(r.path) : undefined}
            onKeyDown={
              act
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onCellClick(r.path);
                    }
                  }
                : undefined
            }
            style={act ? { cursor: 'pointer' } : undefined}
          >
            <title>{text}</title>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={r.leaf ? colour : 'none'}
              fillOpacity={r.leaf ? Math.max(0.55, 0.95 - r.depth * 0.12) : 1}
              stroke={r.leaf ? undefined : colour}
              strokeWidth={r.leaf ? undefined : 1.5}
            />
            {r.w > 44 && r.h > 16 && (
              <text x={r.x + 4} y={r.y + 12} fill={r.leaf ? '#fff' : colour} style={r.leaf ? undefined : { fill: colour }}>
                {name.length * 6.5 > r.w - 8 ? `${name.slice(0, Math.max(1, Math.floor((r.w - 8) / 6.5) - 1))}...` : name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
