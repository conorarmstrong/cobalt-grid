import React, { useMemo } from 'react';
import { isNumericColumn, type ColumnLayout, ROW_DRAG_WIDTH, ROW_SELECT_WIDTH } from './layout.js';
import { computeColumnFooters, type GridRow } from '@cobalt-grid/core';
import type { CobaltGridColumn } from './GridRow.js';
import type { Translate } from './locale.js';

interface Props<T> {
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  /** The rows after filtering, sorting and grouping. Only the data rows are read. */
  rows: GridRow<T>[];
  /** Goes up when a value changes without the row list changing */
  dataVersion: number;
  /** False for server-side rows, which are only partly here */
  aggregate: boolean;
  height: number;
  t: Translate;
  context?: unknown;
}

/**
 * The band under the rows with one cell per column that has a `footer`. It sits in the same
 * sticky block as the pinned bottom rows, so it scrolls sideways with the columns.
 */
export function ColumnFooterRow<T>({ layout, colStart, colEnd, rows, dataVersion, aggregate, height, t, context }: Props<T>) {
  const cells = useMemo(
    () => computeColumnFooters(layout.columns, rows, { aggregate }),
    // dataVersion moves with an edit that leaves the row list the same
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layout.columns, rows, dataVersion, aggregate]
  );
  const cell = (ci: number, zone: 'left' | 'center' | 'right'): React.ReactNode => {
    const col = layout.columns[ci] as CobaltGridColumn<T>;
    const info = cells[ci];
    const style: React.CSSProperties = { width: layout.widths[ci] };
    let cls = 'cg-cell cg-footer-cell';
    if (zone === 'left') {
      style.insetInlineStart = layout.stickyLeft[ci];
      cls += ' cg-pinned-left';
      if (ci === layout.leftCount - 1) cls += ' cg-pinned-left-last';
    } else if (zone === 'right') {
      style.insetInlineEnd = layout.stickyRight[ci];
      cls += ' cg-pinned-right';
      if (ci === layout.centerEnd) cls += ' cg-pinned-right-first';
    } else {
      style.insetInlineStart = layout.centerOffsets[ci];
      cls += ' cg-cell-center-zone';
    }
    const align = col.align ?? (isNumericColumn(col) || col.dataType === 'bigint' ? 'right' : 'left');
    if (align === 'right') cls += ' cg-cell-right';
    else if (align === 'center') cls += ' cg-cell-center';
    let content: React.ReactNode = info?.text ?? null;
    if (info && col.footerRenderer) {
      try {
        content = col.footerRenderer({ column: col, value: info.value, text: info.text, context });
      } catch {
        content = info.text;
      }
    }
    return (
      <div key={col.key} role="gridcell" aria-colindex={ci + 1} className={cls} style={style}>
        {content !== null && content !== undefined && content !== '' && <span className="cg-cell-text">{content}</span>}
      </div>
    );
  };

  const left: React.ReactNode[] = [];
  for (let ci = 0; ci < layout.leftCount; ci++) left.push(cell(ci, 'left'));
  const center: React.ReactNode[] = [];
  for (let ci = colStart; ci < colEnd; ci++) center.push(cell(ci, 'center'));
  const right: React.ReactNode[] = [];
  for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) right.push(cell(ci, 'right'));

  return (
    <div className="cg-row cg-row-pinned cg-row-footer" role="row" aria-label={t('columnFooter')} style={{ height, width: layout.totalWidth }}>
      {layout.hasRowDrag && <div role="gridcell" className="cg-cell cg-cell-util cg-pinned-left" style={{ width: ROW_DRAG_WIDTH, insetInlineStart: 0 }} />}
      {layout.hasRowSelect && (
        <div
          role="gridcell"
          className="cg-cell cg-cell-util cg-pinned-left"
          style={{ width: ROW_SELECT_WIDTH, insetInlineStart: layout.hasRowDrag ? ROW_DRAG_WIDTH : 0 }}
        />
      )}
      {layout.rowNumberWidth > 0 && (
        <div
          role="rowheader"
          className="cg-cell cg-cell-util cg-cell-rownum cg-pinned-left"
          style={{ width: layout.rowNumberWidth, insetInlineStart: layout.rowNumberStart }}
        />
      )}
      {left}
      <div className="cg-center" style={{ width: layout.centerWidth }}>
        {center}
      </div>
      {right}
    </div>
  );
}
