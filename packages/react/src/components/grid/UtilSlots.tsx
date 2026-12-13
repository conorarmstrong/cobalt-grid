import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GridEngine, GridRow } from '@cobalt-grid/core';
import type { CellModel, GridView } from '@cobalt-grid/dom/internal';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { Icon } from './icons.js';
import type { RowContext } from './GridRow.js';

// The checkbox cell and the handle cell of a row, when the app draws them (`rowSelectColumn.render`, `rowDragColumn.render`). The view
// writes a mark in each such cell, `span[data-cg-util]`, that names the row. React draws the app's content into the marks it finds.

/** The kind and row a utility cell's mark names, or null when the cell has no mark */
export function utilMarkOf(c: CellModel): { kind: 'select' | 'drag'; id: string; pinned: boolean } | null {
  const n = c.content.kind === 'nodes' ? c.content.nodes[0] : undefined;
  if (!n || n.key !== 'util' || !n.attrs) return null;
  return { kind: n.attrs['data-cg-util'] as 'select' | 'drag', id: String(n.attrs['data-cg-row']), pinned: n.attrs['data-cg-pin'] !== undefined };
}

interface Mark {
  el: Element;
  kind: 'select' | 'drag';
  row: GridRow<never>;
  rowIndex: number;
  pinned: boolean;
}

/** What the app draws in one mark: the checkbox cell or the handle cell of a row */
export function UtilContent<T>({ kind, row, rowIndex, pinned, engine, rowCtx }: { kind: 'select' | 'drag'; row: GridRow<T>; rowIndex: number; pinned: boolean; engine: GridEngine<T>; rowCtx: RowContext<T> }) {
  if (kind === 'drag') {
    const draggable = row.kind !== 'group' && row.total === undefined && !pinned && (rowCtx.rowDraggable?.(row) ?? true);
    const handle = draggable ? <Icon name="grip" size={14} /> : null;
    return <>{rowCtx.renderDragCell ? rowCtx.renderDragCell({ row, rowIndex, draggable, handle }) : handle}</>;
  }
  const groupSel = engine.getGroupSelection(row);
  const selected = groupSel ? groupSel === 'all' : engine.getState().selectedRowIds.has(row.id);
  const partial = groupSel ? groupSel === 'some' : undefined;
  const selectable = engine.isRowSelectable(row);
  const box = (
    <input
      type="checkbox"
      className="cg-checkbox"
      checked={selected}
      disabled={!selectable && partial === undefined}
      ref={partial === undefined ? undefined : (el) => {
        if (el) el.indeterminate = partial;
      }}
      tabIndex={-1}
      aria-label={rowCtx.t('selectRow')}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => rowCtx.toggleRowSelected(row, rowIndex, pinned ? false : e.shiftKey)}
      onChange={() => undefined}
    />
  );
  return (
    <>
      {rowCtx.renderSelectCell
        ? rowCtx.renderSelectCell({ row, rowIndex, selected, indeterminate: partial === true, selectable, toggle: (shiftKey = false) => rowCtx.toggleRowSelected(row, rowIndex, pinned ? false : shiftKey), checkbox: box })
        : box}
    </>
  );
}

/** Draws the app's content into every mark in the viewport. It scans after each render and after each frame the view draws. */
export function UtilLayer<T>({ view, engine, rowCtx }: { view: GridView<T>; engine: GridEngine<T>; rowCtx: RowContext<T> }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const keys = useRef(new WeakMap<Element, number>());
  const next = useRef(0);
  const scan = () => {
    const s = engine.getState();
    const pins = new Map<string, GridRow<T>>();
    for (const r of [...s.pinnedTopRows, ...s.pinnedBottomRows]) pins.set(String(r.id), r);
    const found: Mark[] = [];
    for (const el of Array.from(view.dom.viewport.querySelectorAll('[data-cg-util]'))) {
      const id = el.getAttribute('data-cg-row') ?? '';
      const pinned = el.hasAttribute('data-cg-pin');
      const ri = pinned ? -1 : Number(el.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const row = pinned ? pins.get(id) : s.visibleRows[ri];
      if (!row || String(row.id) !== id) continue;
      found.push({ el, kind: el.getAttribute('data-cg-util') as 'select' | 'drag', row: row as GridRow<never>, rowIndex: ri, pinned });
    }
    setMarks((prev) => (prev.length === found.length && prev.every((m, i) => m.el === found[i].el && m.row === found[i].row && m.rowIndex === found[i].rowIndex && m.kind === found[i].kind) ? prev : found));
  };
  useIsomorphicLayoutEffect(scan);
  useIsomorphicLayoutEffect(() => view.subscribeViewport(scan), [view]);
  return (
    <>
      {marks.map((m) => {
        let key = keys.current.get(m.el);
        if (key === undefined) keys.current.set(m.el, (key = next.current++));
        return createPortal(<UtilContent<T> kind={m.kind} row={m.row as unknown as GridRow<T>} rowIndex={m.rowIndex} pinned={m.pinned} engine={engine} rowCtx={rowCtx} />, m.el, String(key));
      })}
    </>
  );
}
