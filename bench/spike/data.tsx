import React, { useMemo, useState } from 'react';
import type { ColumnDef } from '@cobalt-grid/core';
import type { CobaltGridColumn } from '@cobalt-grid/react';

export type Rec = Record<string, unknown>;
export type Variant = 'plain' | 'custom3' | 'trivial' | 'heavy';

export const VARIANTS: Variant[] = ['plain', 'custom3', 'trivial', 'heavy'];

/** 200 columns of 50 px. At zoom 0.5 on a 2560 by 1440 screen about 100 columns and 100 rows are visible. */
export const COLUMN_COUNT = 200;
export const COLUMN_WIDTH = 50;
export const ROW_HEIGHT = 28;
export const ROW_COUNT = 8000;
export const ZOOM = 0.5;

const POOL = Array.from({ length: 64 }, (_, i) => `v${(i * 37) % 997}`);

export function makeRows(n = ROW_COUNT): Rec[] {
  const rows: Rec[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r: Rec = { id: i };
    for (let c = 0; c < COLUMN_COUNT; c++) r[`c${c}`] = POOL[(i * 7 + c * 13) % 64];
    rows[i] = r;
  }
  return rows;
}

/** A custom cell with five elements and two hooks, as a stand-in for a real renderer. */
function Heavy({ value }: { value: string }) {
  const [len] = useState(0);
  const style = useMemo(() => ({ color: value.length > 3 ? '#234' : '#789', fontWeight: 500 }), [value]);
  return (
    <div className="spike-heavy" style={{ display: 'flex', gap: 2 }}>
      <span style={style}>{value}</span>
      <i>{value.length + len}</i>
      <b />
      <u>{'.'}</u>
      <em>{value.slice(0, 2)}</em>
    </div>
  );
}

const trivial = ({ value }: { value: unknown }) => <b>{String(value)}</b>;
const heavy = ({ value }: { value: unknown }) => <Heavy value={String(value)} />;

export function makeColumns(variant: Variant): CobaltGridColumn<Rec>[] {
  const custom = (i: number): ((p: { value: unknown }) => React.ReactNode) | undefined => {
    if (variant === 'trivial') return trivial;
    if (variant === 'heavy') return heavy;
    if (variant === 'custom3' && (i === 1 || i === 50 || i === 120)) return trivial;
    return undefined;
  };
  return Array.from({ length: COLUMN_COUNT }, (_, i) => {
    const col: CobaltGridColumn<Rec> = { key: `c${i}`, title: `C${i}`, width: COLUMN_WIDTH };
    const r = custom(i);
    if (r) col.cellRenderer = r as never;
    return col;
  });
}

export type { ColumnDef };
