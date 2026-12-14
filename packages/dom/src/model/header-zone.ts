import type { ColumnLayout } from '../layout.js';
import type { HeaderSlotHost } from '../slots.js';
import type { HeaderLevel } from '@cobalt-grid/core/internal';

// The parts of the header model a first load needs: where a column sits, the cells before and after the columns, and the ids.
// The rest of the model is in header-model.ts, which only the interactive header loads.

/** The level name of group header row `level`, where 0 is the outermost. Kept here so a first load that draws a header does not carry the header keys. */
export const bandLevelName = (level: number): HeaderLevel => (level === 0 ? 'band' : `band${level}`);

export type HeaderTranslate = (key: string, vars?: Record<string, string | number>) => string;

/** Id of a header cell, used by `aria-activedescendant`. A band uses its first column. */
export const headerCellId = (gridId: string, level: HeaderLevel, ci: number): string => `${gridId}-hdr-${level}-${ci}`;

export type Style = Record<string, string>;

export interface Base {
  /** Unique among the cells of its row */
  key: string;
  cls: string;
  style: Style;
  /** Attributes the cell has. A null drops one. */
  attrs: Record<string, string | null>;
  /** The framework draws the whole cell, so the renderer leaves it to the row's portal target */
  slotted: boolean;
}

export interface UtilModel extends Base {
  type: 'util';
  util: 'drag' | 'select' | 'number';
  /** The select box or the corner button goes in this cell */
  content: 'select' | 'corner' | null;
}

export const px = (n: number): string => (n === 0 ? '0' : `${n}px`);

/** Where a column sits: its width and inset, and the classes of its zone. */
export function zoneOf<T>(layout: ColumnLayout<T>, ci: number): { style: Style; cls: string } {
  if (ci < layout.leftCount) {
    return {
      style: { width: px(layout.widths[ci]), 'inset-inline-start': px(layout.stickyLeft[ci]) },
      cls: ` ${'cg-pinned-left'}${ci === layout.leftCount - 1 ? ' cg-pinned-left-last' : ''}`,
    };
  }
  if (ci >= layout.centerEnd) {
    return {
      style: { width: px(layout.widths[ci]), 'inset-inline-end': px(layout.stickyRight[ci]) },
      cls: ` ${'cg-pinned-right'}${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`,
    };
  }
  return { style: { width: px(layout.widths[ci]), 'inset-inline-start': px(layout.centerOffsets[ci]) }, cls: ' cg-cell-center-zone' };
}

function utilCell<T>(
  layout: ColumnLayout<T>,
  util: 'drag' | 'select' | 'number',
  role: 'columnheader' | 'gridcell',
  base: 'header' | 'filter',
  trailing: boolean
): UtilModel {
  const baseCls = base === 'header' ? 'cg-header-cell' : 'cg-floating-filter-cell';
  let style: Style;
  if (util === 'drag') style = layout.dragRight ? { width: px(layout.dragWidth), 'inset-inline-end': '0' } : { width: px(layout.dragWidth), 'inset-inline-start': '0' };
  else if (util === 'select') {
    style = layout.selectRight
      ? { width: px(layout.selectWidth), 'inset-inline-end': px(layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0) }
      : { width: px(layout.selectWidth), 'inset-inline-start': px(layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0) };
  } else style = { width: px(layout.rowNumberWidth), 'inset-inline-start': px(layout.rowNumberStart) };
  if (util !== 'number' && style.width === px(0)) style['border-inline-end-width'] = '0';
  const side = trailing ? (util === 'select' ? layout.selectRight : layout.dragRight) : false;
  const cls = `${baseCls} cg-cell-util${util === 'number' ? ' cg-cell-rownum' : ''} ${trailing ? (side ? 'cg-pinned-right' : 'cg-pinned-left') : 'cg-pinned-left'}`;
  return { type: 'util', key: `u:${util}`, util, cls, style, attrs: { role }, content: null, slotted: false };
}

/** What `utilities` reads of the model input */
export interface UtilInput<T> {
  select: { checked: boolean; indeterminate: boolean; single: boolean } | null;
  rowNumberCorner?: boolean;
  slots?: HeaderSlotHost<T>;
}

/** The cells before and after the columns of one row of the header: the drag, checkbox and row number cells. */
export function utilities<T>(layout: ColumnLayout<T>, base: 'header' | 'filter', input: UtilInput<T>): { leading: UtilModel[]; trailing: UtilModel[] } {
  const role = base === 'header' ? 'columnheader' : 'gridcell';
  const leading: UtilModel[] = [];
  const trailing: UtilModel[] = [];
  if (layout.hasRowDrag && !layout.dragRight) leading.push(utilCell(layout, 'drag', role, base, false));
  if (layout.hasRowSelect && !layout.selectRight) leading.push(utilCell(layout, 'select', role, base, false));
  if (layout.rowNumberWidth > 0) leading.push(utilCell(layout, 'number', role, base, false));
  if (layout.hasRowSelect && layout.selectRight) trailing.push(utilCell(layout, 'select', role, base, true));
  if (layout.hasRowDrag && layout.dragRight) trailing.push(utilCell(layout, 'drag', role, base, true));
  if (base === 'header') {
    for (const c of leading) c.content = c.util === 'select' && input.select ? 'select' : c.util === 'number' && input.rowNumberCorner !== false ? 'corner' : null;
    for (const c of trailing) c.content = c.util === 'select' && input.select ? 'select' : null;
    for (const c of [...leading, ...trailing]) c.slotted = c.content === 'select' && Boolean(input.slots?.wants('selectHeader'));
  }
  return { leading, trailing };
}

