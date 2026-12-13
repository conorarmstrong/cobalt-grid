import type { GridRow } from '@cobalt-grid/core';
import type { RowKindWriter } from '../contracts/feature.js';
import type { CellModel, RowKind, RowModel } from '../contracts/model.js';
import { spanAwareStart } from '../layout.js';
import { buildCellModel, buildUtilityCells, rowDraggable, type ModelEnv } from './cell-model.js';

const SEP = '\u0001';

export type RowZone = 'body' | 'pinnedTop' | 'pinnedBottom';

/** The kind a row has when no feature claims it */
function kindOf<T>(row: GridRow<T>, zone: RowZone): RowKind {
  if (zone === 'pinnedTop') return 'pinnedTop';
  if (zone === 'pinnedBottom') return 'pinnedBottom';
  if (row.total) return 'total';
  return row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading' ? row.kind : 'data';
}

/** What the feature hooks say of the span of one cell */
function spanOf<T>(env: ModelEnv<T>, ri: number, ci: number): { colSpan: number; rowSpan: number; covered: boolean } | undefined {
  for (const h of env.hooks) {
    const span = h.span?.(ri, ci);
    if (span) return span;
  }
  return undefined;
}

/**
 * The cells of a row, in DOM order: leading utility cells, pinned left, the centre columns in range, pinned right, trailing utility cells.
 * The columns the span hooks cover are left out, and a span origin outside the range is drawn when it reaches into it.
 */
function cellsOf<T>(env: ModelEnv<T>, row: GridRow<T>, ri: number, kind: 'data' | 'loading' | 'group' | 'total', pinned: boolean): CellModel[] {
  const { layout } = env;
  const n = layout.columns.length;
  const out: CellModel[] = [];
  const add = (ci: number) => {
    const span = pinned ? undefined : spanOf(env, ri, ci);
    if (span?.covered) return;
    const m = buildCellModel(env, row, ri, ci, kind, pinned);
    if (span && (span.colSpan > 1 || span.rowSpan > 1)) {
      m.span = { colSpan: span.colSpan, rowSpan: span.rowSpan };
      if (span.colSpan > 1) m.attrs['aria-colspan'] = String(span.colSpan);
      if (span.rowSpan > 1) m.attrs['aria-rowspan'] = String(span.rowSpan);
      let width = layout.widths[ci];
      for (let s = 1; s < span.colSpan; s++) width += layout.widths[ci + s] ?? 0;
      m.style.width = width;
      if (span.rowSpan > 1) {
        m.style.height = env.engine.getVirtualizer().getRowHeight(ri) * span.rowSpan;
        m.cls.push('cg-cell-spanned');
      }
      m.key += `${SEP}span${span.colSpan}x${span.rowSpan}${SEP}${m.style.width}${SEP}${m.style.height ?? ''}`;
    }
    out.push(m);
  };
  for (let ci = 0; ci < layout.leftCount; ci++) add(ci);
  // A span that starts before the range and reaches into it is drawn too
  let first = env.colStart;
  if (!pinned) {
    let widest = 1;
    for (const h of env.hooks) widest = Math.max(widest, h.maxColSpan?.() ?? 1);
    if (widest > 1) first = spanAwareStart(env.colStart, layout.leftCount, ri, widest, (r, c) => spanOf(env, r, c));
  }
  for (let ci = first; ci < env.colEnd; ci++) add(ci);
  for (let ci = layout.centerEnd; ci < n; ci++) add(ci);
  return out;
}

/**
 * The model of one row. Core builds the classes, attributes, style and cells of a plain data row. Then the feature hooks run in
 * feature order: `rowKind` claims the row, and every `rowModel` hook decorates it and returns a key part.
 * `ri` is an index into the zone's row list, and `row` is the row at that index.
 */
export function buildRowModel<T>(env: ModelEnv<T>, row: GridRow<T>, ri: number, zone: RowZone = 'body'): RowModel {
  const { layout, options } = env;
  const pinnedZone = zone !== 'body';
  const virtualizer = env.engine.getVirtualizer();
  const height = pinnedZone ? options.rowHeight : virtualizer.getRowHeight(ri);
  const top = pinnedZone ? ri * options.rowHeight : virtualizer.getRowOffset(ri) - env.scale.rebase;
  // A group or a tree parent is selected when all of its rows are, with `groupSelectsChildren`
  const groupSel = !pinnedZone && row.total === undefined ? env.engine.getGroupSelection(row) : null;
  const selected = groupSel ? groupSel === 'all' : env.selectedRowIds.has(row.id);

  let kind = kindOf(row, zone);
  let writer: RowKindWriter<T> | null = null;
  for (const h of env.hooks) {
    writer = h.rowKind?.(row, ri) ?? null;
    if (writer) break;
  }
  if (writer) kind = writer.kind;

  const cls = ['cg-row'];
  if (pinnedZone) cls.push('cg-row-pinned', zone === 'pinnedTop' ? 'cg-row-pinned-top' : 'cg-row-pinned-bottom');
  else cls.push(ri % 2 === 0 ? 'cg-row-even' : 'cg-row-odd');
  if (selected) cls.push('cg-row-selected');
  if (kind === 'group') cls.push('cg-row-group');
  if (kind === 'total' || row.total !== undefined) cls.push('cg-row-total', `cg-row-total-${row.total}`);
  if (options.dragOverRowId !== undefined && options.dragOverRowId !== null && options.dragOverRowId === row.id) cls.push('cg-row-drag-over');
  const mark = options.dropMark;
  if (mark && mark.id === row.id) cls.push(`cg-row-drop-${mark.position}`);
  const change = pinnedZone || kind !== 'data' ? undefined : options.change?.(row);
  if (change?.pending) cls.push('cg-row-pending');
  if (change?.rejection) cls.push('cg-row-rejected');

  // As the React grid numbers them: the body rows follow the header, and the pinned rows have no number of their own
  const aria = env.ariaBase + ri;
  const written = writer?.model(row, ri, env) ?? null;
  const keepCells = written ? written.keepCells : true;
  const cellKind = kind === 'loading' ? 'loading' : kind === 'group' ? 'group' : kind === 'total' ? 'total' : 'data';

  const dragWhole = options.dragWholeRow === true && layout.hasRowDrag && rowDraggable(env, row, pinnedZone) && env.state.editingCell?.rowIndex !== ri;
  const resizable = options.rowResize === true && !pinnedZone && kind !== 'group' && kind !== 'total';
  const m: RowModel = {
    kind,
    rowId: row.id,
    ri,
    ariaRowIndex: aria,
    cls,
    attrs: {
      'data-ri': String(ri),
      'data-row-id': options.testIds ? String(row.id) : undefined,
      // A pinned row that was pinned through the menu or the API can be chosen: it has a box and a menu
      'data-pid': pinnedZone && env.engine.getRowPin(row.id) !== undefined ? String(row.id) : undefined,
      'aria-selected': layout.selectsRows && !pinnedZone ? String(selected) : undefined,
      'aria-busy': change?.pending ? 'true' : undefined,
      title: change?.rejection?.message,
      draggable: dragWhole ? 'true' : undefined,
    },
    style: { height, top, width: layout.totalWidth },
    top,
    height,
    centerWidth: layout.centerWidth,
    body: written?.body ?? null,
    lead: written?.lead,
    bare: written?.bare,
    cells: keepCells ? cellsOf(env, row, ri, cellKind, pinnedZone) : [],
    anchor: resizable ? { tag: 'div', cls: 'cg-row-resize-anchor', key: 'resize', children: [{ tag: 'div', cls: 'cg-row-resize', attrs: { title: options.t('resizeRow'), 'data-cg-part': 'rowResizeEdge' }, style: { width: layout.leading > 0 ? layout.leading : 16 } }] } : undefined,
    utility: keepCells ? buildUtilityCells(env, row, ri, pinnedZone) : [],
    key: '',
  };
  const parts: string[] = [];
  if (written?.key) parts.push(written.key);
  for (const h of env.hooks) {
    const part = h.rowModel?.(m, row, ri);
    if (part) parts.push(part);
  }
  m.key = [
    m.kind,
    m.ariaRowIndex,
    m.cls.join(' '),
    Object.keys(m.attrs).map((k) => `${k}=${m.attrs[k] ?? ''}`).join(SEP),
    Object.keys(m.style).map((k) => `${k}:${m.style[k] ?? ''}`).join(SEP),
    m.centerWidth,
    m.cells.map((c) => c.key).join(SEP + SEP),
    m.utility.map((c) => c.key).join(SEP + SEP),
    m.anchor ? `anchor${m.anchor.children![0].style!.width}` : '',
    ...parts,
  ].join(SEP);
  return m;
}

/** The models of the rows `start` to `end`, both included, of the body. */
export function buildRowModels<T>(env: ModelEnv<T>, start: number, end: number): RowModel[] {
  const rows = env.state.visibleRows;
  const out: RowModel[] = [];
  for (let ri = Math.max(0, start); ri <= end && ri < rows.length; ri++) out.push(buildRowModel(env, rows[ri], ri));
  return out;
}
