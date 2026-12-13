import React, { useEffect, useSyncExternalStore } from 'react';
import { isCellEditable, type GridRow } from '@cobalt-grid/core';
import type { CellParams } from '@cobalt-grid/dom/internal';
import { editorsPart } from '../lazyParts.js';
import type { CobaltGridColumn, RowContext } from './GridRow.js';

const idle = () => 'idle' as const;

/** The plain stars or bar until the code for editing them has loaded */
function Edit({ fallback, render }: { fallback: React.ReactNode; render: (m: typeof import('./ExtraEditors.js')) => React.ReactNode }) {
  useSyncExternalStore(editorsPart.subscribe, editorsPart.status, idle);
  useEffect(() => {
    editorsPart.request();
  }, []);
  const part = editorsPart.get();
  return <>{part ? render(part) : fallback}</>;
}

/**
 * The content of a rating or progress cell with `editInPlace`: stars or a bar that a click sets. Cells that cannot be edited, and the
 * cells of pinned rows (`interactive` false), draw the plain stars or bar.
 */
export function InPlaceCell<T>({ params, rowCtx, interactive }: { params: CellParams<T>; rowCtx: RowContext<T>; interactive: boolean }) {
  const { value, row, column } = params;
  const col = column as CobaltGridColumn<T>;
  if (value === null || value === undefined || value === '') return null;
  const editable = interactive && isCellEditable(col, row, { enabled: rowCtx.treeEnabled, aggregate: rowCtx.treeAggregate }, rowCtx.readOnly);
  if (col.dataType === 'progress') {
    const pct = Math.max(0, Math.min(100, Number(value) || 0));
    const plain = (
      <span className="cg-progress" role="img" aria-label={`${pct}%`}>
        <span className="cg-progress-track">
          <span className="cg-progress-fill" style={{ width: `${pct}%` }} />
        </span>
        <span className="cg-progress-label">{`${pct}%`}</span>
      </span>
    );
    return editable ? <Edit fallback={plain} render={(m) => <m.ProgressEdit pct={pct} label={col.title} onSet={(v) => rowCtx.setInPlace(row, col, v)} />} /> : plain;
  }
  const stars = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
  const plain = (
    <span className="cg-rating" role="img" aria-label={rowCtx.t('ratingLabel', { n: stars })}>
      <span className="cg-rating-on">{'★'.repeat(stars)}</span>
      <span className="cg-rating-off">{'★'.repeat(5 - stars)}</span>
    </span>
  );
  return editable ? <Edit fallback={plain} render={(m) => <m.RatingEdit stars={stars} label={col.title} onSet={(v) => rowCtx.setInPlace(row, col, v)} />} /> : plain;
}
